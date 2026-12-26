import { memoryAdapter } from '@authward/memory'
import { describe, expect, it } from 'vitest'
import { auditLog, organization, sso, twoFactor, webhooks } from '../src/index'
import { Browser, PASSWORD, pluginAuth } from './fixtures/harness'
import { codeFor, enableTotp } from './fixtures/two-factor'

const OLD = 'k9X2mQ7vL4pR8sT1wY6zA3bC5dE0fG2hJ7nM'
const NEW = 'Zq8Wn3Lp6Rt1Vy4Bx7Cm2Dk5Fh9Gj0Hs3Ka8'

/** One app deployed three times on one database: before, during and after a rotation. */
function deployments() {
  const database = memoryAdapter()
  const deploy = (secret: string, previousSecrets: string[] = []) =>
    pluginAuth([organization(), twoFactor(), auditLog(), webhooks(), sso()], {
      secret,
      previousSecrets,
      database,
    }).auth
  return { before: deploy(OLD), during: deploy(NEW, [OLD]), after: deploy(NEW) }
}

async function enrolled(auth: ReturnType<typeof deployments>['before']) {
  const browser = new Browser(auth)
  await browser.call('/sign-up/email', {
    body: { name: 'Ada', email: 'ada@example.com', password: PASSWORD },
  })
  return enableTotp(browser)
}

async function signInWithTotp(auth: ReturnType<typeof deployments>['before'], totpURI: string) {
  const browser = new Browser(auth)
  await browser.call('/sign-in/email', { body: { email: 'ada@example.com', password: PASSWORD } })
  return browser.json('/two-factor/verify', { body: { code: await codeFor(totpURI, 30_000) } })
}

describe('rotating the secret with plugins', () => {
  it('locks authenticator apps out when the old secret goes before a reseal', async () => {
    // Arrange
    const { before, after } = deployments()
    const { totpURI } = await enrolled(before)

    // Act
    const signIn = await signInWithTotp(after, totpURI)

    // Assert
    expect(signIn.status).not.toBe(200)
  })

  it('keeps authenticator apps working once the values were moved', async () => {
    // Arrange
    const { before, during, after } = deployments()
    const { totpURI } = await enrolled(before)

    // Act
    const report = await during.api.resealSecrets({ body: {} })
    const signIn = await signInWithTotp(after, totpURI)

    // Assert
    expect(report.columns).toContainEqual({
      model: 'twoFactor',
      field: 'secret',
      current: 0,
      resealed: 1,
      unreadable: 0,
    })
    expect(report.keyed.map((item) => `${item.model}.${item.field}`)).toEqual([
      'twoFactor.backupCodes',
      'auditEvent.hash',
      'auditHead.signature',
    ])
    expect(signIn.status).toBe(200)
  })

  it('moves a secret on its own when the user signs in during the rotation', async () => {
    // Arrange
    const { before, during } = deployments()
    const { totpURI } = await enrolled(before)

    // Act
    const signIn = await signInWithTotp(during, totpURI)
    const report = await during.api.resealSecrets({ body: { dryRun: true } })

    // Assert
    expect(signIn.status).toBe(200)
    expect(report.columns.find((item) => item.model === 'twoFactor')).toMatchObject({ current: 1 })
    expect(report.remaining).toBe(0)
  })

  it('covers webhook and SSO secrets too', async () => {
    // Arrange
    const { before, during, after } = deployments()
    const seed = await before.$context
    const { seal, unseal } = await import('@authward/core')
    await seed.store.create('webhookEndpoint', {
      url: 'https://hooks.example.com',
      events: ['*'],
      enabled: true,
      secret: await seal(seed, 'webhook-secret', 'whsec_1'),
      previousSecret: await seal(seed, 'webhook-secret', 'whsec_0'),
    })
    await seed.store.create('ssoConnection', {
      organizationId: 'o1',
      providerId: 'acme',
      name: 'Acme',
      issuer: 'https://id.acme.com',
      clientId: 'c',
      clientSecret: await seal(seed, 'sso-client-secret', 's3cret'),
      scopes: [],
      enabled: true,
    })

    // Act
    const report = await during.api.resealSecrets({ body: {} })

    // Assert
    const context = await after.$context
    const [hook] = await context.store.findMany<Record<string, string>>('webhookEndpoint')
    const [connection] = await context.store.findMany<Record<string, string>>('ssoConnection')
    const open = (purpose: string, value: unknown) => unseal(context, purpose, String(value))
    expect(report.remaining).toBe(0)
    expect(await open('webhook-secret', hook?.secret)).toBe('whsec_1')
    expect(await open('webhook-secret', hook?.previousSecret)).toBe('whsec_0')
    expect(await open('sso-client-secret', connection?.clientSecret)).toBe('s3cret')
  })
})
