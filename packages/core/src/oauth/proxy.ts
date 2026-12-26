import { createKeyring } from '../crypto/keyring'
import { type HasKeyring, seal, unseal } from '../crypto/sealed'
import { AuthwardError } from '../domain/errors'
import { authOrigin, type UrlContext } from '../http/callback-url'
import { isTrustedOrigin } from '../options/origin-pattern'
import type { ResolvedOAuthProxy } from '../options/social-types'
import { claimOnce } from '../verification/claim'

const PREFIX = 'proxy.'
const PURPOSE = 'oauth-proxy'
/** As long as the state it carries. */
const TTL = 600

interface Envelope {
  /** The preview's origin. */
  readonly origin: string
  readonly state: string
  readonly provider: string
  readonly expiresAt: number
}

const keyrings = new WeakMap<ResolvedOAuthProxy, HasKeyring>()

function keysOf(proxy: ResolvedOAuthProxy): HasKeyring {
  let keys = keyrings.get(proxy)
  if (!keys) {
    keys = { keyring: createKeyring(proxy.secret) }
    keyrings.set(proxy, keys)
  }
  return keys
}

/** The proxy settings when this deployment is a preview, not production itself. */
function previewProxy(ctx: UrlContext): ResolvedOAuthProxy | undefined {
  const proxy = ctx.context.resolved.oauthProxy
  return proxy && authOrigin(ctx) !== proxy.productionOrigin ? proxy : undefined
}

/** The callback registered at the provider: production's, on a preview. */
export function proxiedCallback(ctx: UrlContext, providerId: string): string | undefined {
  const proxy = previewProxy(ctx)
  return proxy && `${proxy.productionOrigin}${ctx.context.basePath}/callback/${providerId}`
}

/**
 * On a preview, seals the state with this preview's origin, so production knows where the
 * callback belongs. Only a holder of the shared secret can make one.
 */
export async function proxiedState(
  ctx: UrlContext,
  provider: string,
  state: string,
): Promise<string> {
  const proxy = previewProxy(ctx)
  if (!proxy) return state
  const envelope: Envelope = {
    origin: authOrigin(ctx),
    state,
    provider,
    expiresAt: ctx.context.now().getTime() + TTL * 1000,
  }
  return PREFIX + (await seal(keysOf(proxy), PURPOSE, JSON.stringify(envelope)))
}

/**
 * On production, finds the preview a callback belongs to. The browser is sent on with the
 * same code. Production never sees a token: the code is useless without the PKCE verifier in
 * that browser's cookie for the preview.
 * @returns the preview's callback URL, or `null` for a callback of this deployment
 * @throws AuthwardError STATE_MISMATCH for a forged, expired, used or not allowed state
 */
export async function previewCallback(
  ctx: UrlContext,
  providerId: string,
  query: Readonly<Record<string, string | undefined>>,
): Promise<string | null> {
  const { state } = query
  if (!state?.startsWith(PREFIX)) return null
  const proxy = ctx.context.resolved.oauthProxy
  const json = proxy && (await unseal(keysOf(proxy), PURPOSE, state.slice(PREFIX.length)))
  const envelope = json ? (JSON.parse(json) as Envelope) : null
  const now = ctx.context.now().getTime()
  if (
    !proxy ||
    !envelope ||
    envelope.provider !== providerId ||
    envelope.expiresAt <= now ||
    !isTrustedOrigin(envelope.origin, proxy.previewOrigins) ||
    !(await claimOnce(ctx.context, PURPOSE, envelope.state, TTL))
  )
    throw new AuthwardError('STATE_MISMATCH')
  const url = new URL(
    `${ctx.context.basePath}/callback/${encodeURIComponent(providerId)}`,
    envelope.origin,
  )
  for (const [key, value] of Object.entries({ ...query, state: envelope.state }))
    if (value !== undefined) url.searchParams.set(key, value)
  return url.toString()
}
