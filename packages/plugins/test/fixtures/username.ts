import { twoFactor, type UsernameOptions, username } from '../../src/index'
import { Browser, PASSWORD, pluginAuth } from './harness'

export type Extra = Parameters<typeof pluginAuth>[1]
export const EMAIL = 'ada@example.com'

/** An app with usernames, and people who each come from their own address. */
export function usernameAuth(options: UsernameOptions = {}, extra: Extra = {}) {
  const { auth, events } = pluginAuth([username(options), twoFactor()], extra)
  let next = 0
  const browser = () => new Browser(auth, { 'x-real-ip': `203.0.113.${++next}` })
  const signUp = (name: string, body: Record<string, unknown> = {}, from = browser()) =>
    from.json('/sign-up/username', {
      body: { username: name, email: EMAIL, password: PASSWORD, ...body },
    })
  const signIn = (name: string, password = PASSWORD, from = browser()) =>
    from.json('/sign-in/username', { body: { username: name, password } })
  const available = (name: string) =>
    browser().json('/username/available', { body: { username: name } })
  return { auth, events, browser, signUp, signIn, available }
}
