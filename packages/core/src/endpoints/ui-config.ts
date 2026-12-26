import { findCredentialAccount } from '../credentials/accounts'
import { createEndpoint, type Endpoint } from '../http/endpoint'
import { getCurrentSession } from '../session/current-session'

/** What a sign-in page may know about the server before anyone signs in. */
export interface UiConfig {
  readonly emailPassword: {
    readonly enabled: boolean
    /** `false` when new email sign-ups are closed. */
    readonly signUp: boolean
    readonly minPasswordLength: number
  }
  /** The social providers, in the order they were set up. */
  readonly providers: readonly { readonly id: string; readonly label: string }[]
  readonly changeEmail: boolean
  readonly deleteAccount: boolean
  /** The plugins, by id, with what each one lets pages know, such as `{ days: 30 }`. */
  readonly plugins: Readonly<Record<string, Readonly<Record<string, string | number | boolean>>>>
  /** Whether the signed-in user has a password, or `null` when nobody is signed in. */
  readonly hasPassword: boolean | null
}

/**
 * `GET /ui-config`: what is turned on, so sign-in and account pages show only what works. It
 * holds nothing an attacker couldn't learn by calling the routes, and no option values
 * beyond the ones listed in {@link UiConfig}.
 */
export const uiConfig: Endpoint<'/ui-config', 'GET', undefined, undefined, UiConfig> =
  createEndpoint('/ui-config', { method: 'GET' }, async (ctx): Promise<UiConfig> => {
    ctx.setHeader('cache-control', 'no-store')
    const { resolved, store } = ctx.context
    const { emailAndPassword } = resolved
    const current = await getCurrentSession(ctx, { disableRefresh: true })
    const account = current ? await findCredentialAccount(store, current.user.id) : null
    return {
      emailPassword: {
        enabled: emailAndPassword.enabled,
        signUp: emailAndPassword.enabled && !emailAndPassword.disableSignUp,
        minPasswordLength: emailAndPassword.minPasswordLength,
      },
      providers: [...resolved.socialProviders.values()].map(({ id, name }) => ({
        id,
        label: name,
      })),
      changeEmail: resolved.changeEmailEnabled,
      deleteAccount: resolved.deleteUserEnabled,
      plugins: Object.fromEntries(
        resolved.plugins.map((plugin) => [plugin.id, plugin.publicInfo ?? {}]),
      ),
      hasPassword: current ? Boolean(account?.passwordHash) : null,
    }
  })
