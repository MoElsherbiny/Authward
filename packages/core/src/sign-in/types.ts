import type { AuthwardError } from '../domain/errors'
import type { Session, User } from '../domain/models'
import type { EndpointContext } from '../http/endpoint'

/** How the user proved who they are, such as `email-password`. */
export type SignInMethod = 'email-password' | (string & {})

/** One sign-in attempt, after the password or other first factor was accepted. */
export interface SignInAttempt {
  readonly user: User & Record<string, unknown>
  readonly method: SignInMethod
  readonly ipAddress: string | null
  readonly userAgent: string | null
  /**
   * Facts plugins share during this attempt. Earlier plugins write, later ones read.
   * For example `trustedDevices` sets `trustedDevice`, which `riskChecks` reads.
   */
  readonly facts: Record<string, unknown>
}

/** What a plugin wants to happen with a sign-in. The strictest answer wins. */
export type SignInDecision =
  | { readonly action: 'allow' }
  | { readonly action: 'challenge'; readonly reason?: string }
  | {
      readonly action: 'block'
      readonly reason?: string
      /** What the user gets in place of `SIGN_IN_BLOCKED`, when they can act on it. */
      readonly error?: AuthwardError
    }

/** What a plugin sees once a session has started. */
export interface SignInSuccess extends SignInAttempt {
  readonly session: Session
  /** The method of the passed challenge, such as `totp`, or `null` when there was none. */
  readonly challengePassed: string | null
}

/** A plugin's part in sign-in: score it, offer challenge methods and react to the result. */
export interface SignInGate {
  /**
   * Runs for every plugin before any `assess`, to add facts to `attempt.facts`.
   * For example `trustedDevices` reads its cookie here so `twoFactor` can skip the challenge.
   */
  readonly inspect?: (attempt: SignInAttempt, ctx: EndpointContext) => void | Promise<void>
  /** Looks at the attempt. Return nothing to have no opinion. */
  readonly assess?: (
    attempt: SignInAttempt,
    ctx: EndpointContext,
  ) => SignInDecision | undefined | Promise<SignInDecision | undefined>
  /**
   * The challenge methods this plugin can check for this user, most preferred first.
   * `firstMethod` is how they signed in, so a plugin can leave out the same factor.
   */
  readonly challengeMethods?: (
    user: User & Record<string, unknown>,
    ctx: EndpointContext,
    firstMethod: SignInMethod,
  ) => readonly string[] | Promise<readonly string[]>
  /** Runs when a challenge starts, for example to send an email code. */
  readonly onChallenge?: (
    attempt: SignInAttempt & { readonly methods: readonly string[] },
    ctx: EndpointContext,
  ) => void | Promise<void>
  /**
   * Whether this user may have a session at all, whatever the method: false for a banned one.
   * Asked again right after a session starts, with the user as stored then, so a ban placed
   * during a slow password check still counts, and before an admin acts as the user.
   */
  readonly mayHoldSession?: (
    user: User & Record<string, unknown>,
    ctx: Pick<EndpointContext, 'context'>,
  ) => boolean | Promise<boolean>
  /**
   * Runs after the session starts, including after a passed challenge. An error is logged and
   * the sign-in goes on, so a failing extra can't lock people out.
   */
  readonly onSuccess?: (success: SignInSuccess, ctx: EndpointContext) => void | Promise<void>
  /**
   * Set when a sign-in must not go on without `onSuccess`. An error then ends the new session
   * and fails the request. Default false.
   */
  readonly onSuccessRequired?: boolean
  /**
   * True when this plugin can challenge a user who set nothing up, for example with an emailed
   * code. Plugins that ask for challenges use it to warn about users they would lock out.
   */
  readonly challengesAnyone?: boolean
}

/** What sign-in returns when a challenge is needed instead of a session. */
export interface SignInChallenge {
  /** The preferred method, such as `totp` or `email-otp`. */
  readonly challenge: string
  /** Every method the user can pass the challenge with. */
  readonly methods: readonly string[]
}
