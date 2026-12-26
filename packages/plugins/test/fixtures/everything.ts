import type { AuthPlugin } from '@authward/core'
import * as plugins from '../../src'
import { Browser, PASSWORD, pluginAuth } from './harness'
import { codeFor, enableTotp } from './two-factor'

export const NUMBER = '+14155550123'
export type Order = 'as documented' | 'reversed'

/** An app with every plugin that takes part in an ordinary user's life, in either order. */
export function everythingAuth(order: Order) {
  const outbox = { texts: [] as string[], codes: [] as string[], links: [] as string[] }
  const linked: string[] = []
  const list: AuthPlugin[] = [
    plugins.captcha({
      provider: 'cloudflare-turnstile',
      secretKey: 'secret',
      endpoints: [],
      fetch: (async () => Response.json({ success: false })) as typeof fetch,
    }),
    plugins.haveIBeenPwned({ fetch: (async () => new Response('')) as typeof fetch }),
    plugins.anonymous({ onLinkAccount: ({ anonymousUser }) => void linked.push(anonymousUser.id) }),
    plugins.magicLink({ sendMagicLink: ({ url }) => void outbox.links.push(url) }),
    plugins.emailOtp({ sendVerificationOTP: ({ otp }) => void outbox.codes.push(otp) }),
    plugins.phoneNumber({ sendOTP: ({ code }) => void outbox.texts.push(code) }),
    plugins.trustedDevices(),
    plugins.twoFactor({
      otp: { sendCode: ({ code }) => void outbox.codes.push(code) },
      stepUp: true,
    }),
    plugins.riskChecks(),
    plugins.lastLoginMethod(),
    plugins.multiSession(),
    plugins.organization(),
    plugins.apiKey(),
    plugins.admin(),
    plugins.webhooks(),
    plugins.auditLog(),
    plugins.privacy({ eraseAuditLog: true }),
  ]
  const ordered = order === 'reversed' ? list.reverse() : list
  // The one rule between these plugins: privacy comes after the audit log.
  const isPrivacy = (plugin: AuthPlugin) => plugin.id === 'privacy'
  ordered.push(...ordered.splice(ordered.findIndex(isPrivacy), 1))
  const { auth, events } = pluginAuth(ordered, {
    rateLimit: { enabled: false },
    user: { deleteUser: { enabled: true }, changeEmail: { enabled: true } },
  })
  let address = 0

  /** A new device with its own address. */
  const device = (): Browser => {
    address += 1
    return new Browser(auth, { 'x-real-ip': `198.51.100.${address}` })
  }

  /** Signs a person up on a new device. */
  async function person(name: string) {
    const browser = device()
    const email = `${name.toLowerCase()}@example.com`
    const { data } = await browser.json<{ user: { id: string } }>('/sign-up/email', {
      body: { name, email, password: PASSWORD },
    })
    const setUpTotp = () => enableTotp(browser)
    return { browser, email, id: data.user.id, setUpTotp }
  }

  const signInOn = (browser: Browser, email: string) =>
    browser.json<Record<string, unknown>>('/sign-in/email', { body: { email, password: PASSWORD } })

  return { auth, events, outbox, linked, device, person, signInOn, codeFor }
}

/** Every stored row that still names the user anywhere, as `table: row`. */
export async function rowsNaming(
  auth: ReturnType<typeof everythingAuth>['auth'],
  userId: string,
): Promise<string[]> {
  const { store, schema } = await auth.$context
  const found: string[] = []
  for (const model of Object.keys(schema))
    for (const row of await store.findMany(model)) {
      const text = JSON.stringify(row)
      if (text.includes(userId)) found.push(`${model}: ${text}`)
    }
  return found
}
