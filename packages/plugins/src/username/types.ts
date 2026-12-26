/** Options for {@link username}. */
export interface UsernameOptions {
  /** The shortest username, in characters. Default 3. */
  readonly minLength?: number
  /** The longest username, in characters. Default 30, at most 64. */
  readonly maxLength?: number
  /**
   * What a username may look like, checked in its normalized form. Default letters `a` to `z`,
   * digits, and single `.`, `_` or `-` between them. `@` and spaces are always refused, so a
   * username is never mistaken for an email. A pattern that allows other alphabets also allows
   * names that look alike.
   */
  readonly pattern?: RegExp
  /**
   * How two spellings become the same name. Default Unicode NFKC and lower case, so `Ada` and
   * `ada` are one username.
   */
  readonly normalize?: (username: string) => string
  /** Names nobody can take, added to the built-in list of names such as `admin` and `support`. */
  readonly reserved?: readonly string[]
  /** Set `false` to leave out the built-in list of reserved names. */
  readonly builtInReserved?: boolean
  /** Your own check, such as a list of rude words. Return `false` to refuse a name. */
  readonly validate?: (username: string) => boolean | Promise<boolean>
  /**
   * Lets anyone ask whether a name is free, for a sign-up form. Default true, with a rate
   * limit. Sign-up itself always says when a name is taken.
   */
  readonly availability?: boolean
  /** Refuses new users through `signUp.username`. Default false. */
  readonly disableSignUp?: boolean
  /**
   * Makes the email optional at sign-up. A user without one gets a made-up address under
   * `no-email.invalid`, can't reset a forgotten password by email, and is told nothing by email.
   * It can't be used with `requireEmailVerification`. Default false.
   */
  readonly emailOptional?: boolean
  /**
   * Days a name stays unavailable to others after its user changes it, so nobody can pose as
   * them. Default 30. 0 frees it at once.
   */
  readonly releaseAfterDays?: number
}

/** The options with every default filled in. */
export interface ResolvedUsername {
  readonly minLength: number
  readonly maxLength: number
  readonly pattern: RegExp
  readonly normalize: (username: string) => string
  readonly reserved: ReadonlySet<string>
  readonly validate: ((username: string) => boolean | Promise<boolean>) | undefined
  readonly availability: boolean
  readonly disableSignUp: boolean
  readonly emailOptional: boolean
  readonly releaseAfterDays: number
}

/** Why a username can't be used. */
export type UsernameProblem = 'invalid' | 'reserved' | 'taken'

/** What `isUsernameAvailable` answers. */
export interface UsernameAvailability {
  readonly available: boolean
  /** Missing when the name is free. */
  readonly reason?: UsernameProblem
}
