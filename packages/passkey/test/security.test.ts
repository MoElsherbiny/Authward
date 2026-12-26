import type { AuthPlugin } from '@authward/core'
import { SettingsService, type VerifiedRegistrationResponse } from '@simplewebauthn/server'
import { isoCBOR } from '@simplewebauthn/server/helpers'
import { describe, expect, it } from 'vitest'
import { passkey } from '../src'
import { checkAttestation } from '../src/attestation'
import { resolvePasskey } from '../src/service'
import { softAuthenticator } from './fixtures/authenticator'
import { BASE, Browser, pluginAuth, signedUp } from './fixtures/harness'
import { createTestCa } from './fixtures/x509'

const YUBIKEY = 'cb69481e-8ff7-4039-93ec-0a2729a154a8'
const OTHER = '11111111-2222-3333-4444-555555555555'
type Info = NonNullable<VerifiedRegistrationResponse['registrationInfo']>

const attestationInfo = (fmt: string, aaguid: string, x5c: Uint8Array[]): Info => {
  const attStmt = new Map(x5c.length > 0 ? [['x5c', x5c]] : [])
  const object = new Map<string, unknown>([
    ['fmt', fmt],
    ['attStmt', attStmt],
  ])
  return {
    fmt,
    aaguid,
    attestationObject: isoCBOR.encode(object as never),
    credentialDeviceType: 'singleDevice',
    userVerified: true,
  } as unknown as Info
}

describe('attestation root isolation and AAGUID binding (High #9)', () => {
  it('accepts a valid chain with matching FIDO AAGUID extension without mutating global roots', async () => {
    const caA = await createTestCa('Root A')
    const caB = await createTestCa('Root B')
    const leafA = await caA.signLeaf({ aaguid: YUBIKEY })
    const beforeGlobal = SettingsService.getRootCertificates({ identifier: 'packed' })

    // Constructing plugin A must NOT leak Root A into SettingsService or plugin B.
    passkey({
      attestation: 'direct',
      allowedAaguids: [YUBIKEY],
      attestationRoots: { packed: [caA.pem] },
    })
    const settingsA = resolvePasskey({
      attestation: 'direct',
      allowedAaguids: [YUBIKEY],
      attestationRoots: { packed: [caA.pem] },
    })
    const settingsB = resolvePasskey({
      attestation: 'direct',
      allowedAaguids: [YUBIKEY],
      attestationRoots: { packed: [caB.pem] },
    })
    const settingsEmpty = resolvePasskey({
      attestation: 'direct',
      allowedAaguids: [YUBIKEY],
    })

    expect(SettingsService.getRootCertificates({ identifier: 'packed' })).toEqual(beforeGlobal)
    await expect(
      checkAttestation(settingsA, attestationInfo('packed', YUBIKEY, [leafA])),
    ).resolves.toBeUndefined()
    await expect(
      checkAttestation(settingsB, attestationInfo('packed', YUBIKEY, [leafA])),
    ).rejects.toMatchObject({
      code: 'PASSKEY_NOT_ALLOWED',
    })
    await expect(
      checkAttestation(settingsEmpty, attestationInfo('packed', YUBIKEY, [leafA])),
    ).rejects.toMatchObject({ code: 'PASSKEY_NOT_ALLOWED' })
  })

  it('rejects unbound, mismatched, or critical AAGUID extensions and does not inherit built-in android-key roots', async () => {
    const ca = await createTestCa('Root')
    const leafNoExt = await ca.signLeaf()
    const leafWrongAaguid = await ca.signLeaf({ aaguid: OTHER })
    const leafCritical = await ca.signLeaf({ aaguid: YUBIKEY, criticalAaguid: true })
    const seen: boolean[] = []
    const settings = resolvePasskey({
      attestation: 'direct',
      attestationRoots: { packed: [ca.pem] },
      verifyAttestation: (details) => {
        seen.push(details.trusted)
        return true
      },
    })
    const restricted = resolvePasskey({
      attestation: 'direct',
      allowedAaguids: [YUBIKEY],
      attestationRoots: { packed: [ca.pem] },
    })

    await checkAttestation(settings, attestationInfo('packed', YUBIKEY, [leafNoExt]))
    await checkAttestation(settings, attestationInfo('packed', YUBIKEY, [leafWrongAaguid]))
    await checkAttestation(settings, attestationInfo('packed', YUBIKEY, [leafCritical]))
    await checkAttestation(settings, attestationInfo('android-key', YUBIKEY, [leafNoExt]))

    expect(seen).toEqual([false, false, false, false])
    await expect(
      checkAttestation(restricted, attestationInfo('packed', YUBIKEY, [leafNoExt])),
    ).rejects.toMatchObject({ code: 'PASSKEY_NOT_ALLOWED' })
    await expect(
      checkAttestation(restricted, attestationInfo('android-key', YUBIKEY, [leafNoExt])),
    ).rejects.toMatchObject({ code: 'PASSKEY_NOT_ALLOWED' })
  })
})

describe('same-factor passkey challenge bypass without twoFactorEnabled (High #10)', () => {
  it('refuses passkey as a second step after a risk-challenged passkey sign-in even when twoFactorEnabled is false', async () => {
    const riskChallenge: AuthPlugin = {
      id: 'risk-challenge',
      signIn: {
        assess: (attempt) =>
          attempt.facts.multiFactor === true ? undefined : { action: 'challenge', reason: 'risk' },
        challengeMethods: () => ['email-otp'],
      },
    }
    const { auth } = pluginAuth([passkey(), riskChallenge], { rateLimit: { enabled: false } })
    const ada = await signedUp(auth)
    const key = await softAuthenticator(BASE, 'app.test')
    const regOpts = await ada.json<never>('/passkey/generate-register-options')
    await ada.json('/passkey/verify-registration', { body: { response: key.create(regOpts.data) } })

    const browser = new Browser(auth)
    const authOpts = await browser.json<never>('/passkey/generate-authenticate-options')
    const first = await browser.json<{ methods?: string[] }>('/sign-in/passkey', {
      body: { response: await key.get(authOpts.data, { userVerified: false }) },
    })
    const twoFactorOpts = await browser.json<{ code: string }>('/passkey/two-factor-options', {
      post: true,
    })
    const twoFactorVerify = await browser.json<{ code: string }>('/passkey/verify-two-factor', {
      body: { response: await key.get(authOpts.data, { userVerified: true }) },
    })

    expect(first.data.methods).toEqual(['email-otp'])
    expect(twoFactorOpts.status).toBe(404)
    expect(twoFactorOpts.data.code).toBe('FEATURE_DISABLED')
    expect(twoFactorVerify.status).toBe(404)
    expect(twoFactorVerify.data.code).toBe('FEATURE_DISABLED')
  })
})

describe('deviceType (BE flag) immutability on assertion (Med #14)', () => {
  it('rejects assertion when singleDevice passkey flips BE bit to multiDevice', async () => {
    const { auth } = pluginAuth([passkey()], { rateLimit: { enabled: false } })
    const ada = await signedUp(auth)
    const key = await softAuthenticator(BASE, 'app.test')
    const regOpts = await ada.json<never>('/passkey/generate-register-options')
    await ada.json('/passkey/verify-registration', {
      body: { response: key.create(regOpts.data, { backupEligible: false }) },
    })

    const browser = new Browser(auth)
    const authOpts = await browser.json<never>('/passkey/generate-authenticate-options')
    const flipped = await browser.json<{ code: string }>('/sign-in/passkey', {
      body: { response: await key.get(authOpts.data, { backupEligible: true }) },
    })

    expect(flipped.status).toBe(400)
    expect(flipped.data.code).toBe('PASSKEY_VERIFICATION_FAILED')
  })

  it('rejects assertion when multiDevice passkey flips BE bit to singleDevice', async () => {
    const { auth } = pluginAuth([passkey()], { rateLimit: { enabled: false } })
    const ada = await signedUp(auth)
    const key = await softAuthenticator(BASE, 'app.test')
    const regOpts = await ada.json<never>('/passkey/generate-register-options')
    await ada.json('/passkey/verify-registration', {
      body: { response: key.create(regOpts.data, { backupEligible: true }) },
    })

    const browser = new Browser(auth)
    const authOpts = await browser.json<never>('/passkey/generate-authenticate-options')
    const flipped = await browser.json<{ code: string }>('/sign-in/passkey', {
      body: { response: await key.get(authOpts.data, { backupEligible: false }) },
    })

    expect(flipped.status).toBe(400)
    expect(flipped.data.code).toBe('PASSKEY_VERIFICATION_FAILED')
  })
})
