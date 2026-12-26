import { post, sessionChanged, type UiClient } from '../client'
import { type RedirectAnswer, type RequestFlow, requestFlow } from './request'

/** Which app asked to sign the person out. Both may be unknown. */
export interface LogoutData {
  readonly clientName: string | null
  readonly redirectOrigin: string | null
}

/** The "Sign out?" page of the OpenID provider, for requests any site could have made. */
export interface LogoutFlow extends RequestFlow<LogoutData> {
  /** Signs out. Returns where to send the browser, or `null` to stay on the last step. */
  readonly confirm: () => Promise<string | null>
}

const text = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value.slice(0, 512) : null

/** Creates the sign-out flow from `?logout_request=`. */
export function logoutFlow(
  client: UiClient,
  options: { readonly logoutRequest: string | null | undefined },
): LogoutFlow {
  const logout_request = options.logoutRequest ?? ''
  const path = '/oidc/logout/confirm'
  const { base, answer } = requestFlow(
    logout_request,
    () => client.$fetch<unknown>({ path, method: 'GET', query: { logout_request } }),
    (data): LogoutData => {
      const row = (data ?? {}) as Readonly<Record<string, unknown>>
      return { clientName: text(row.clientName), redirectOrigin: text(row.redirectOrigin) }
    },
  )
  const confirm = (): Promise<string | null> =>
    answer(async () => {
      const result = await post<RedirectAnswer>(client, path, { logout_request })
      if (!result.error) await sessionChanged(client)
      return result
    })
  return { ...base, confirm }
}
