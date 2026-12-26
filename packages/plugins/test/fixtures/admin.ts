import type { EmailLinkData } from '@authward/core'
import { admin } from '../../src/admin/plugin'
import type { AdminOptions } from '../../src/admin/types'
import { Browser, PASSWORD, pluginAuth, proveSession } from './harness'

/** An auth instance with the admin plugin, verification emails captured, and people to sign up. */
export function adminAuth(
  options: AdminOptions = {},
  extra: Parameters<typeof pluginAuth>[1] = {},
  withoutProof = false,
) {
  const verification: EmailLinkData[] = []
  const { auth, events } = pluginAuth([admin(options)], {
    emailVerification: { sendVerificationEmail: (data) => void verification.push(data) },
    user: { changeEmail: { enabled: true }, deleteUser: { enabled: true } },
    ...extra,
  })
  let address = 0

  /** Signs a person up, gives them a role straight in the database, and returns their browser. */
  async function person(name: string, role?: string) {
    address += 1
    const browser = new Browser(auth, { 'x-real-ip': `10.0.0.${address}` })
    const email = `${name.toLowerCase()}@example.com`
    const signUp = await browser.json<{ user: { id: string } }>('/sign-up/email', {
      body: { name, email, password: PASSWORD },
    })
    const id = signUp.data.user.id
    if (role) {
      const context = await auth.$context
      await context.store.update('user', [{ field: 'id', value: id }], { role })
    }
    if (role && !withoutProof && options.stepUpWithin === undefined)
      await proveSession(auth, browser)
    return { browser, email, id }
  }

  /** Signs in with a password in a new browser. */
  async function signInAs(email: string, password = PASSWORD) {
    address += 1
    const browser = new Browser(auth, { 'x-real-ip': `10.0.1.${address}` })
    const answer = await browser.json('/sign-in/email', { body: { email, password } })
    return { browser, status: answer.status, data: answer.data }
  }

  return { auth, events, person, signInAs, verification }
}
