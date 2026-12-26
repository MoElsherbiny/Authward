import type { AuthOptions } from '@authward/core'
import { apiKey } from '../../src/api-key/plugin'
import { auditLog } from '../../src/audit-log/plugin'
import { privacy } from '../../src/privacy/plugin'
import type { PrivacyOptions } from '../../src/privacy/types'
import { Browser, PASSWORD, pluginAuth } from '../fixtures/harness'

export const CONSENTS = {
  terms: { version: '2026-12', required: true },
  marketing: { version: '1' },
} as const

/** Auth with the privacy plugin, the audit log and API keys, so plugin tables are covered. */
export function privacyAuth(
  options: PrivacyOptions = { consents: CONSENTS },
  extra: Omit<Partial<AuthOptions>, 'plugins'> = {},
) {
  const { auth, events } = pluginAuth([auditLog(), apiKey(), privacy(options)], {
    user: { deleteUser: { enabled: true } },
    ...extra,
  })

  /** Signs Ada up, agreeing to the terms, and gives her an API key. */
  async function ada(consent: unknown = ['terms']) {
    const browser = new Browser(auth, { 'x-real-ip': '203.0.113.7', 'user-agent': 'TestAgent' })
    const signUp = await browser.json<{ user: { id: string } }>('/sign-up/email', {
      body: { name: 'Ada', email: 'ada@example.com', password: PASSWORD, consent },
    })
    await browser.call('/api-key/create', { body: { name: 'ci' } })
    return { browser, id: signUp.data.user.id }
  }

  return { auth, events, ada }
}

/** Rows of a model for a user, straight from the store. */
export async function rowsOf(
  auth: Pick<ReturnType<typeof privacyAuth>['auth'], '$context'>,
  model: string,
  userId: string,
): Promise<Record<string, unknown>[]> {
  const context = await auth.$context
  return context.store.findMany(model, { where: [{ field: 'userId', value: userId }] })
}
