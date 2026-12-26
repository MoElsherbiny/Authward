import {
  type AuthContext,
  type EndpointContext,
  type EventListener,
  emitEvent,
  randomString,
  type SignInGate,
} from '@authward/core'
import { accountProviderId, eq } from './rows'
import type { SamlResult } from './ticket'

/** The table that ties sessions to sessions at the identity provider, for single logout. */
export const SESSION_MODEL = 'samlSession'
/** Browsers keep a cookie at most 400 days, so no session outlives its row. */
const KEEP_MS = 400 * 86_400_000
/** How long a sign-in may wait for its second factor. */
const WAIT_MS = 15 * 60_000
const WAITING = 'pending:'

type Row = Record<string, unknown>

/** How the identity provider names a signed-in user and their session. */
export interface SamlSessionRow {
  readonly id: string
  readonly sessionId: string
  readonly connectionId: string
  readonly userId: string
  readonly nameId: string
  readonly nameIdFormat: string | null
  readonly nameQualifier: string | null
  readonly spNameQualifier: string | null
  readonly sessionIndex: string | null
  readonly expiresAt: Date
}

const inMs = (context: AuthContext, ms: number) => new Date(context.now().getTime() + ms)

/**
 * Remembers which session at the identity provider a session here belongs to. Without a
 * session yet, because a second factor is still asked for, it waits for one.
 */
export async function linkSession(
  context: AuthContext,
  result: SamlResult,
  userId: string,
  sessionId: string | null,
): Promise<void> {
  if (!result.nameId) return
  await context.store.create(SESSION_MODEL, {
    sessionId: sessionId ?? `${WAITING}${randomString(32)}`,
    connectionId: result.connectionId,
    userId,
    nameId: result.nameId,
    nameIdFormat: result.nameIdFormat ?? null,
    nameQualifier: result.nameQualifier ?? null,
    spNameQualifier: result.spNameQualifier ?? null,
    sessionIndex: result.sessionIndex ?? null,
    expiresAt: inMs(context, sessionId ? KEEP_MS : WAIT_MS),
  })
}

/** Gives a waiting link its session once the second factor passed. */
export const linkAfterChallenge: SignInGate = {
  async onSuccess({ method, challengePassed, session, user }, { context }) {
    if (!challengePassed || !method.startsWith(accountProviderId(''))) return
    const connectionId = method.slice(accountProviderId('').length)
    const [waiting] = await context.store.findMany<SamlSessionRow & Row>(SESSION_MODEL, {
      where: [
        ...eq({ connectionId, userId: user.id }),
        { field: 'sessionId', value: WAITING, operator: 'starts_with' },
        { field: 'expiresAt', value: context.now(), operator: 'gt' },
      ],
      sortBy: { field: 'createdAt', direction: 'desc' },
      limit: 1,
    })
    if (waiting)
      await context.store.update(SESSION_MODEL, eq({ id: waiting.id }), {
        sessionId: session.id,
        expiresAt: inMs(context, KEEP_MS),
      })
  },
}

/** Forgets the link when a session ends, and moves it when the session gets a new id. */
export const followSessions: EventListener = async ({ type, sessionId, detail }, context) => {
  if (!context || !sessionId) return
  if (type === 'sign-out' || type === 'session.revoked')
    await context.store.deleteMany(SESSION_MODEL, eq({ sessionId }))
  if (type === 'session.rotated')
    await context.store.updateMany(SESSION_MODEL, eq({ sessionId: detail?.sourceSessionId }), {
      sessionId,
    })
}

/**
 * The sessions a logout request is about: those of the named user, and only the listed ones
 * when the request lists any. A session whose index was never sent counts as listed.
 */
export async function sessionsNamed(
  context: AuthContext,
  connectionId: string,
  nameId: string,
  indexes: readonly string[],
): Promise<SamlSessionRow[]> {
  const rows = await context.store.findMany<SamlSessionRow & Row>(SESSION_MODEL, {
    where: eq({ connectionId, nameId }),
  })
  if (indexes.length === 0) return rows
  return rows.filter((row) => row.sessionIndex === null || indexes.includes(row.sessionIndex))
}

/** Ends sessions here because the user signed out at the identity provider. */
export async function endSessions(
  ctx: EndpointContext,
  rows: readonly SamlSessionRow[],
): Promise<void> {
  const { sessions, store } = ctx.context
  for (const row of rows) {
    const session = await sessions.findById(row.sessionId)
    if (session) {
      await sessions.revoke(session)
      await emitEvent(ctx, {
        type: 'session.revoked',
        userId: row.userId,
        sessionId: row.sessionId,
        detail: { via: 'saml-logout' },
      })
    }
    await store.deleteMany(SESSION_MODEL, eq({ id: row.id }))
  }
}
