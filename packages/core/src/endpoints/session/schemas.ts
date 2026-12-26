import { z } from 'zod'
import type { StandardSchemaV1 } from '../../validation/standard-schema'

/** A flag that may arrive as `true` from `auth.api` or as `"true"` in a query string. */
const flag = z
  .union([z.boolean(), z.enum(['true', 'false']).transform((value) => value === 'true')])
  .optional()

/** Query input for `getSession`. */
export interface GetSessionQuery {
  readonly disableCookieCache?: boolean | 'true' | 'false' | undefined
  readonly disableRefresh?: boolean | 'true' | 'false' | undefined
}

/** `getSession` query, as validated. */
export interface GetSessionQueryOutput {
  readonly disableCookieCache?: boolean | undefined
  readonly disableRefresh?: boolean | undefined
}

export const getSessionQuery: StandardSchemaV1<GetSessionQuery | undefined, GetSessionQueryOutput> =
  z
    .object({ disableCookieCache: flag, disableRefresh: flag })
    .optional()
    .transform((value) => value ?? {})

/** Body for `revokeSession`. */
export interface RevokeSessionBody {
  readonly sessionId: string
  /** The current password, when the sign-in is older than `session.freshAge`. */
  readonly password?: string | undefined
}

const password = z.string().min(1).max(1024).optional()

export const revokeSessionBody: StandardSchemaV1<RevokeSessionBody> = z.object({
  sessionId: z.string().min(1).max(255),
  password,
})

/** Body for `revokeOtherSessions`. */
export interface RevokeOtherSessionsBody {
  /** The current password, when the sign-in is older than `session.freshAge`. */
  readonly password?: string | undefined
}

export const revokeOtherSessionsBody: StandardSchemaV1<
  RevokeOtherSessionsBody | undefined,
  RevokeOtherSessionsBody
> = z
  .object({ password })
  .optional()
  .transform((value) => value ?? {})
