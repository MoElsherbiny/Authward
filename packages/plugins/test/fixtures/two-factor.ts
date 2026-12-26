import { fromBase32 } from '../../src/two-factor/base32'
import { totpCode } from '../../src/two-factor/totp'
import type { Browser } from './harness'
import { PASSWORD } from './harness'

/** The current authenticator code for an `otpauth://` link. */
export async function codeFor(uri: string, offsetMs = 0): Promise<string> {
  const secret = new URL(uri).searchParams.get('secret') ?? ''
  const bytes = fromBase32(secret)
  if (!bytes) throw new Error('bad secret')
  return totpCode(bytes, Date.now() + offsetMs)
}

/** Turns on authenticator-app two-factor for the signed-in browser. */
export async function enableTotp(browser: Browser) {
  const enabled = await browser.json<{ totpURI: string; backupCodes: string[] }>(
    '/two-factor/enable',
    { body: { password: PASSWORD } },
  )
  const { totpURI, backupCodes } = enabled.data
  await browser.json('/two-factor/confirm', { body: { code: await codeFor(totpURI) } })
  return { totpURI, backupCodes }
}
