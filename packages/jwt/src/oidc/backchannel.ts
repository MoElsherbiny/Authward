import {
  type AuthContext,
  bytesToBase64Url,
  checkHost,
  defaultResolveHost,
  emitEvent,
  randomBytes,
} from '@authward/core'
import { SignJWT } from 'jose'
import { signingKey } from '../keys'
import { issuerOf } from '../settings'
import { isLogoutTarget } from './client-checks'
import type { Provider } from './provider'
import type { GrantRow, OidcClientRow } from './rows'
import { CLIENTS, GRANTS } from './schema'
import type { ResolvedOidc } from './types'

const EVENT = 'http://schemas.openid.net/event/backchannel-logout'
/** Seconds a logout token works. The spec advises at most two minutes. */
const LIFETIME = 120
const TIMEOUT = 5000

/** One notice: an app, and the user's session there that ended. */
interface Notice {
  readonly client: OidcClientRow
  readonly url: string
  readonly userId: string
  readonly sessionId: string
}

/** A logout token (OpenID Connect Back-Channel Logout section 2.4). It never has a nonce. */
async function logoutToken(context: AuthContext, provider: Provider, notice: Notice) {
  const { jwt } = provider
  const { client, userId, sessionId } = notice
  const key = await signingKey(context, jwt, client.idTokenAlgorithm ?? jwt.algorithm)
  const now = Math.floor(context.now().getTime() / 1000)
  return new SignJWT({ sid: sessionId, events: { [EVENT]: {} } })
    .setProtectedHeader({ alg: key.alg, kid: key.kid, typ: 'logout+jwt' })
    .setIssuer(issuerOf(jwt, context))
    .setAudience(client.clientId)
    .setSubject(userId)
    .setIssuedAt(now)
    .setExpirationTime(now + LIFETIME)
    .setJti(bytesToBase64Url(randomBytes(16)))
    .sign(key.key)
}

/** Whether the URL may be called now, looking its host up unless it is one of your own. */
async function reachable(context: AuthContext, settings: ResolvedOidc, url: string) {
  if (!isLogoutTarget(settings, url)) return false
  if (settings.internalHosts.has(new URL(url).hostname)) return true
  const { resolveHost } = settings
  const resolve =
    resolveHost === undefined ? defaultResolveHost(context.resolved.fetch) : resolveHost
  return (await checkHost(url, resolve)) === 'public'
}

async function deliver(context: AuthContext, provider: Provider, notice: Notice): Promise<boolean> {
  const { url } = notice
  if (!(await reachable(context, provider.settings, url))) return false
  try {
    const response = await context.resolved.fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        logout_token: await logoutToken(context, provider, notice),
      }).toString(),
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT),
    })
    await response.body?.cancel()
    return response.status === 200 || response.status === 204
  } catch {
    return false
  }
}

async function send(context: AuthContext, provider: Provider, notice: Notice): Promise<void> {
  const event = {
    userId: notice.userId,
    sessionId: notice.sessionId,
    detail: { clientId: notice.client.clientId },
  }
  if (await deliver(context, provider, notice))
    await emitEvent({ context }, { type: 'oidc.logout-sent', ...event })
  else await emitEvent({ context }, { type: 'oidc.logout-failed', ...event })
}

/** Marks the sign-ins of one session told, and is true only for the request that did it. */
async function claim(context: AuthContext, userId: string, sessionId: string, clientId: string) {
  const changed = await context.store.updateMany(
    GRANTS,
    [
      { field: 'userId', value: userId },
      { field: 'sessionId', value: sessionId },
      { field: 'clientId', value: clientId },
      { field: 'loggedOutAt', value: null },
    ],
    { loggedOutAt: context.now() },
  )
  return changed > 0
}

/** The user's sign-ins no app was told about yet, whose session is over. */
async function endedGrants(context: AuthContext, userId: string): Promise<GrantRow[]> {
  const open = await context.store.findMany<GrantRow>(GRANTS, {
    where: [
      { field: 'userId', value: userId },
      { field: 'loggedOutAt', value: null },
    ],
  })
  const ids = [...new Set(open.map((grant) => grant.sessionId))]
  const live = await Promise.all(ids.map((id) => context.sessions.findById(id)))
  const over = new Set(ids.filter((_, index) => live[index] === null))
  return open.filter((grant) => over.has(grant.sessionId))
}

/**
 * Tells every app with a `backchannelLogoutURI` that a session of the user it was signed in
 * through is over. Each app gets one try, as the spec asks; a failure gives an event.
 */
export async function notifyLogout(
  context: AuthContext,
  provider: Provider,
  userId: string,
): Promise<void> {
  const { store } = context
  const targets = await store.findMany<OidcClientRow>(CLIENTS, {
    where: [
      { field: 'backchannelLogoutURI', value: null, operator: 'ne' },
      { field: 'disabled', value: false },
    ],
  })
  if (targets.length === 0) return
  const byId = new Map(targets.map((client) => [client.clientId, client]))
  const notices = new Map<string, Notice>()
  for (const { clientId, sessionId } of await endedGrants(context, userId)) {
    const client = byId.get(clientId)
    const url = client?.backchannelLogoutURI
    if (!client || !url || notices.has(`${clientId} ${sessionId}`)) continue
    if (await claim(context, userId, sessionId, clientId))
      notices.set(`${clientId} ${sessionId}`, { client, url, userId, sessionId })
  }
  if (notices.size === 0) return
  await context.background('back-channel logout', () =>
    Promise.all([...notices.values()].map((notice) => send(context, provider, notice))),
  )
}
