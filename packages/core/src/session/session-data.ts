import type { Session, User } from '../domain/models'

/** A session as clients see it: everything except the token hash. */
export type PublicSession = Omit<Session, 'tokenHash'> & Record<string, unknown>

/** A user as clients see it, with any plugin fields. */
export type PublicUser = User & Record<string, unknown>

/** What `getSession` returns for a signed-in request. */
export interface SessionData {
  readonly session: PublicSession
  readonly user: PublicUser
}
