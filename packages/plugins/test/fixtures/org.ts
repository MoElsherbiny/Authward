import { organization } from '../../src/organization/plugin'
import type { OrganizationOptions } from '../../src/organization/types'
import { Browser, PASSWORD, pluginAuth } from './harness'

type Json = Record<string, unknown>

/** An auth instance with the organization plugin, and a way to sign people up. */
export function orgAuth(
  options: OrganizationOptions = {},
  extra: Parameters<typeof pluginAuth>[1] = {},
) {
  const { auth, events } = pluginAuth([organization(options)], extra)

  /** Signs a person up (email verified unless told otherwise) and returns their browser. */
  async function person(name: string, { verified = true, headers = {} } = {}) {
    const browser = new Browser(auth, headers)
    const email = `${name.toLowerCase()}@example.com`
    const signUp = await browser.json<{ user: { id: string } }>('/sign-up/email', {
      body: { name, email, password: PASSWORD },
    })
    const context = await auth.$context
    if (verified)
      await context.store.update('user', [{ field: 'id', value: signUp.data.user.id }], {
        emailVerified: true,
      })
    return { browser, email, id: signUp.data.user.id }
  }

  /** Creates an organization in someone's browser and returns its id. */
  async function createOrg(browser: Browser, name: string, slug = name.toLowerCase()) {
    const created = await browser.json<{ organization: { id: string } }>('/organization/create', {
      body: { name, slug },
    })
    if (created.status !== 200) throw new Error(`create failed: ${JSON.stringify(created.data)}`)
    return created.data.organization.id
  }

  /** Invites someone and has them accept, returning the new member's browser. */
  async function join(
    owner: Browser,
    organizationId: string,
    name: string,
    role = 'member',
  ): Promise<{ browser: Browser; id: string; email: string }> {
    const invitee = await person(name)
    const invited = await owner.json<{ id: string }>('/organization/invite-member', {
      body: { organizationId, email: invitee.email, role },
    })
    const accepted = await invitee.browser.json<Json>('/organization/accept-invitation', {
      body: { invitationId: invited.data.id },
    })
    if (accepted.status !== 200) throw new Error(`accept failed: ${JSON.stringify(accepted.data)}`)
    return invitee
  }

  return { auth, events, person, createOrg, join }
}
