import { admin } from '../../src/admin/plugin'
import { apiKey } from '../../src/api-key/plugin'
import type { ApiKeyOptions } from '../../src/api-key/types'
import { Browser, PASSWORD, pluginAuth } from './harness'

/** An auth instance with the API key plugin and people to sign up. */
export function apiKeyAuth(
  options: ApiKeyOptions = {},
  extra: Parameters<typeof pluginAuth>[1] = {},
) {
  const { auth, events } = pluginAuth([apiKey(options), admin()], extra)
  let address = 0

  /** Signs a person up and returns their browser and id. */
  async function person(name: string) {
    address += 1
    const browser = new Browser(auth, { 'x-real-ip': `10.0.2.${address}` })
    const email = `${name.toLowerCase()}@example.com`
    const signUp = await browser.json<{ user: { id: string } }>('/sign-up/email', {
      body: { name, email, password: PASSWORD },
    })
    return { browser, email, id: signUp.data.user.id }
  }

  return { auth, events, person }
}
