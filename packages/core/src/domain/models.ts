/** A person who can sign in. */
export interface User {
  id: string
  name: string
  email: string
  emailVerified: boolean
  image: string | null
  createdAt: Date
  updatedAt: Date
}

/**
 * A signed-in session. Only a SHA-256 hash of the session token is stored, so a copy
 * of this table cannot be used to sign in.
 */
export interface Session {
  id: string
  userId: string
  tokenHash: string
  expiresAt: Date
  ipAddress: string | null
  userAgent: string | null
  /** True for a session made with its own shorter length, which is never extended. */
  fixedExpiry?: boolean | null
  createdAt: Date
  updatedAt: Date
}

/** A way to sign in for a user: a password, or a link to an OAuth provider. */
export interface Account {
  id: string
  userId: string
  providerId: string
  accountId: string
  passwordHash: string | null
  /** Hashes of earlier passwords, newest first, when password history is on. */
  passwordHistory: string[] | null
  accessToken: string | null
  refreshToken: string | null
  idToken: string | null
  accessTokenExpiresAt: Date | null
  refreshTokenExpiresAt: Date | null
  scope: string | null
  createdAt: Date
  updatedAt: Date
}

/** A single-use value, such as an email verification token, stored as a hash. */
export interface Verification {
  id: string
  identifier: string
  valueHash: string
  expiresAt: Date
  createdAt: Date
  updatedAt: Date
}
