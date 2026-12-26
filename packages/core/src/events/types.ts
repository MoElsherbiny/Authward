import type { AuthContext } from '../services/context'

/** Every event Authward emits. Plugins may emit their own types too. */
export type AuthEventType =
  | 'user.created'
  | 'user.updated'
  | 'user.deleted'
  | 'user.deletion-scheduled'
  | 'user.deletion-cancelled'
  | 'user.credentials-removed'
  | 'sign-in.succeeded'
  | 'sign-in.failed'
  | 'sign-in.challenged'
  | 'sign-in.challenge-failed'
  | 'sign-in.blocked'
  | 'sign-out'
  | 'session.revoked'
  | 'session.rotated'
  | 'password.changed'
  | 'password.reset'
  | 'password.check-failed'
  | 'email.changed'
  | 'email.verified'
  | 'account.linked'
  | 'account.unlinked'
  | (string & {})

/** One security event, such as a sign-in or a password change. */
export interface AuthEvent {
  readonly type: AuthEventType
  /** The user the event is about, when known. */
  readonly userId: string | null
  /** Who did it, when that is someone else, such as an admin. */
  readonly actorId?: string | null
  readonly sessionId?: string | null
  readonly ipAddress: string | null
  readonly userAgent: string | null
  /** The id of the request behind it, as in the logs and the `x-request-id` answer header. */
  readonly requestId?: string | null
  readonly at: Date
  /** Extra facts, such as the risk score or the challenge method. Never secrets. */
  readonly detail?: Readonly<Record<string, unknown>>
}

/** What a caller passes to `emit`. Time, IP and user agent are filled in when left out. */
export type EmitInput = Omit<AuthEvent, 'at' | 'ipAddress' | 'userAgent'> &
  Partial<Pick<AuthEvent, 'ipAddress' | 'userAgent'>>

/** Receives every event. Errors are logged and never break the request. */
export type EventListener = (event: AuthEvent, context?: AuthContext) => void | Promise<void>
