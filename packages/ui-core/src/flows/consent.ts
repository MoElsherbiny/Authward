import { post, type UiClient } from '../client'
import { type RedirectAnswer, type RequestFlow, requestFlow } from './request'

/** Who asks for access, for what, and where the person goes next. */
export interface ConsentData {
  readonly clientName: string
  /** `false` for an app the site's owner did not add. The name is only what it calls itself. */
  readonly verified: boolean
  /** The host that vouches for the app, when it is known by a document there. */
  readonly clientHost: string | null
  readonly scopes: readonly string[]
  /** The API the access is for, when the app named one. */
  readonly resource: string | null
  /** The site, or the app link, the person goes to next. */
  readonly redirectOrigin: string | null
  /** `true` when a program on this device gets the answer, which any program could pose as. */
  readonly onDevice: boolean
}

/** The consent page of the OpenID provider. */
export interface ConsentFlow extends RequestFlow<ConsentData> {
  /** Answers, and returns where to send the browser, also after a no. */
  readonly accept: () => Promise<string | null>
  readonly deny: () => Promise<string | null>
}

const text = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value.slice(0, 512) : null

function consentData(answer: unknown): ConsentData | null {
  const row = (answer ?? {}) as Readonly<Record<string, unknown>>
  const clientName = text(row.clientName) ?? text(row.clientId)
  if (!clientName) return null
  return {
    clientName,
    verified: row.verified === true,
    clientHost: text(row.clientHost),
    scopes: Array.isArray(row.scopes) ? row.scopes.filter((s) => typeof s === 'string') : [],
    resource: text(row.resource),
    redirectOrigin: text(row.redirectOrigin),
    onDevice: row.redirectKind === 'loopback' || row.redirectKind === 'app',
  }
}

/** Creates the consent flow from `?consent_request=`. Needs the `jwt` plugin's OpenID provider. */
export function consentFlow(
  client: UiClient,
  options: { readonly consentRequest: string | null | undefined },
): ConsentFlow {
  const consentRequest = options.consentRequest ?? ''
  const { base, answer } = requestFlow(
    consentRequest,
    () =>
      client.$fetch<unknown>({
        path: '/oidc/consent',
        method: 'GET',
        query: { consent_request: consentRequest },
      }),
    consentData,
  )
  const decide = (accept: boolean): Promise<string | null> =>
    answer(() => post<RedirectAnswer>(client, '/oidc/consent', { consentRequest, accept }))
  return { ...base, accept: () => decide(true), deny: () => decide(false) }
}
