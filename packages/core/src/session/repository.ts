import type { Session } from '../domain/models'

/** What a new session needs. The repository adds the id and timestamps. */
export interface NewSession {
  readonly userId: string
  readonly tokenHash: string
  readonly expiresAt: Date
  readonly ipAddress: string | null
  readonly userAgent: string | null
  readonly fixedExpiry?: boolean
  /** Values for extra session fields. */
  readonly data?: Readonly<Record<string, unknown>>
}

/** The columns of a new session. Extra fields never replace the built-in ones. */
export function newSessionRow({ data, ...session }: NewSession): Record<string, unknown> {
  return { ...data, ...session }
}

/** Where sessions live: the database, secondary storage, or both. */
export interface SessionRepository {
  create(data: NewSession): Promise<Session>
  findByTokenHash(tokenHash: string): Promise<Session | null>
  findById(id: string): Promise<Session | null>
  listByUser(userId: string): Promise<Session[]>
  /** Moves the expiry. Returns the updated session, or `null` when it is gone. */
  extend(session: Session, expiresAt: Date): Promise<Session | null>
  /** Changes extra fields. Returns the updated session, or `null` when it is gone. */
  update(session: Session, data: Readonly<Record<string, unknown>>): Promise<Session | null>
  delete(session: Session): Promise<void>
  /** Ends every session of a user except `keepId`, and returns how many it found. */
  deleteForUser(userId: string, keepId?: string): Promise<number>
}
