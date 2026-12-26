/** What `sendMagicLink` gets. */
export interface MagicLinkData {
  readonly email: string
  /** The full link to send, such as `https://app.com/api/auth/magic-link/verify?token=…`. */
  readonly url: string
  /** The raw token, for apps that build their own link. */
  readonly token: string
}

/** Options for {@link magicLink}. */
export interface MagicLinkOptions {
  /** Sends the link. Required. An error is logged and never shows in the answer. */
  readonly sendMagicLink: (data: MagicLinkData, request: Request) => void | Promise<void>
  /** Seconds a link works. Default 300 (five minutes). */
  readonly expiresIn?: number
  /**
   * Links one address may get per hour. Past it the answer stays the same and nothing is sent.
   * Default 10.
   */
  readonly maxLinksPerHour?: number
  /** Only existing users can sign in. Default false. */
  readonly disableSignUp?: boolean
}

/** {@link MagicLinkOptions} with defaults. */
export interface ResolvedMagicLink {
  readonly sendMagicLink: MagicLinkOptions['sendMagicLink']
  readonly expiresIn: number
  readonly maxLinksPerHour: number
  readonly disableSignUp: boolean
}

/** What a magic link token stands for. Stored inside the hashed verification row. */
export interface MagicLinkSubject {
  /** The email, normalized. */
  readonly e: string
  /** The name for a new user, if given. */
  readonly n?: string
  /** A hash of the browser id that asked for the link. */
  readonly b: string
}
