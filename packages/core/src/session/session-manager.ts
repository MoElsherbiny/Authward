import type { Session } from '../domain/models'
import type { ModelDefinition } from '../domain/schema'
import type { ResolvedSessionOptions } from '../options/session-types'
import type { SessionRepository } from './repository'
import { checkSessionValues, extraSessionValues } from './session-fields'
import { createSessionToken, hashToken } from './token'

/** Where a session was started from. */
export interface SessionMeta {
  readonly ipAddress: string | null
  readonly userAgent: string | null
}

/** A new session and its token. The token is only ever in the cookie, never stored. */
export interface CreatedSession {
  readonly session: Session
  readonly token: string
}

/** Settings for one new session. */
export interface CreateSessionOptions {
  /**
   * Seconds until it expires, for a session shorter than `session.expiresIn`, such as an
   * admin impersonating a user. Kept between 60 seconds and `session.expiresIn`. A shorter
   * session is never extended.
   */
  readonly expiresIn?: number
  /** Values for extra session fields. They win over `session.initialFields`. */
  readonly data?: Readonly<Record<string, unknown>>
}

/** Creates, finds, refreshes and revokes sessions. Read it as `ctx.context.sessions`. */
export interface SessionManager {
  create(userId: string, meta: SessionMeta, options?: CreateSessionOptions): Promise<CreatedSession>
  /** Finds a live session by its token. Expired sessions are deleted and give `null`. */
  findByToken(token: string): Promise<Session | null>
  findById(id: string): Promise<Session | null>
  /** Extends the session when it is older than `updateAge`, up to `maxLifetime` after sign-in. */
  refreshIfDue(session: Session): Promise<{ session: Session; refreshed: boolean }>
  /**
   * Changes extra session fields, wherever the session is stored. Returns `null` when the
   * session is gone.
   * @throws AuthwardError VALIDATION_ERROR for an unknown field or a wrong type
   */
  update(session: Session, data: Readonly<Record<string, unknown>>): Promise<Session | null>
  /** Every live session of a user, newest first. */
  listForUser(userId: string): Promise<Session[]>
  revoke(session: Session): Promise<void>
  /** Revokes every session of a user except `keepId`. Returns how many it revoked. */
  revokeForUser(userId: string, keepId?: string): Promise<number>
  /** Replaces a session with a new one and token, keeping its extra fields. */
  rotate(session: Session, meta: SessionMeta): Promise<CreatedSession>
}

/** Settings for {@link createSessionManager}. */
export interface SessionManagerOptions {
  readonly repository: SessionRepository
  readonly settings: ResolvedSessionOptions
  readonly now: () => Date
  /** The session model, to check extra fields. */
  readonly model: ModelDefinition
  /** Works out extra fields for every new session. */
  readonly initialFields?: InitialSessionFields | undefined
}

/** What `session.initialFields` receives about a new session. */
export interface NewSessionInput extends SessionMeta {
  readonly userId: string
}

/** Fills extra fields of a new session, wherever sessions are stored. */
export type InitialSessionFields = (
  input: NewSessionInput,
) => Readonly<Record<string, unknown>> | Promise<Readonly<Record<string, unknown>>>

/** Builds the session manager over a repository. */
export function createSessionManager(options: SessionManagerOptions): SessionManager {
  const { repository, settings, now, model, initialFields } = options
  const expiry = (seconds = settings.expiresIn) => new Date(now().getTime() + seconds * 1000)
  const isLive = (session: Session) => session.expiresAt.getTime() > now().getTime()
  const lifetime = (seconds: number | undefined) =>
    seconds === undefined ? settings.expiresIn : Math.min(Math.max(seconds, 60), settings.expiresIn)
  const start = async (
    userId: string,
    meta: SessionMeta,
    row: { data: Readonly<Record<string, unknown>>; expiresIn?: number | undefined },
  ): Promise<CreatedSession> => {
    const token = createSessionToken()
    const session = await repository.create({
      userId,
      tokenHash: await hashToken(token),
      expiresAt: expiry(lifetime(row.expiresIn)),
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      ...(row.expiresIn === undefined ? {} : { fixedExpiry: true }),
      data: row.data,
    })
    return { session, token }
  }

  const manager: SessionManager = {
    async create(userId, meta, options = {}) {
      const initial = await initialFields?.({ userId, ...meta })
      const data = checkSessionValues(model, { ...initial, ...options.data })
      return start(userId, meta, { data, expiresIn: options.expiresIn })
    },
    update: (session, data) => repository.update(session, checkSessionValues(model, data)),
    async findByToken(token) {
      const session = await repository.findByTokenHash(await hashToken(token))
      if (!session) return null
      if (isLive(session)) return session
      await repository.delete(session)
      return null
    },
    async findById(id) {
      const session = await repository.findById(id)
      return session && isLive(session) ? session : null
    },
    async refreshIfDue(session) {
      if (settings.disableRefresh || session.fixedExpiry) return { session, refreshed: false }
      const issuedAt = session.expiresAt.getTime() - settings.expiresIn * 1000
      if (now().getTime() < issuedAt + settings.updateAge * 1000)
        return { session, refreshed: false }
      // Never past the absolute lifetime, counted from sign-in.
      const cap = session.createdAt.getTime() + settings.maxLifetime * 1000
      const next = Math.min(expiry().getTime(), cap)
      if (next <= session.expiresAt.getTime()) return { session, refreshed: false }
      const updated = await repository.extend(session, new Date(next))
      return updated ? { session: updated, refreshed: true } : { session, refreshed: false }
    },
    async listForUser(userId) {
      return (await repository.listByUser(userId)).filter(isLive)
    },
    revoke: (session) => repository.delete(session),
    revokeForUser: (userId, keepId) => repository.deleteForUser(userId, keepId),
    async rotate(session, meta) {
      const remaining = Math.floor((session.expiresAt.getTime() - now().getTime()) / 1000)
      const created = await start(session.userId, meta, {
        data: extraSessionValues(model, session),
        ...(session.fixedExpiry ? { expiresIn: remaining } : {}),
      })
      await repository.delete(session)
      return created
    },
  }
  return manager
}
