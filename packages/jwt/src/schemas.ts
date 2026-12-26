import { z } from 'zod'
import type { JwtTokenType } from './types'

type Claims = z.ZodType<Record<string, unknown>, Record<string, unknown>>
type TokenType = z.ZodType<JwtTokenType, JwtTokenType>

const claimsRecord: Claims = z
  .record(z.string().min(1).max(64), z.unknown())
  .refine((claims) => Object.keys(claims).length <= 30, 'Use at most 30 claims.')

const tokenType: TokenType = z.enum(['JWT', 'at+jwt', 'client+jwt'])

/** Body of the server-only sign route. */
export const signBody: z.ZodObject<{
  subject: z.ZodString
  claims: z.ZodOptional<Claims>
  expiresIn: z.ZodOptional<z.ZodNumber>
}> = z.object({
  subject: z.string().min(1).max(255),
  claims: claimsRecord.optional(),
  expiresIn: z.number().int().min(1).max(86_400).optional(),
})

/** Body of the server-only verify route. */
export const verifyBody: z.ZodObject<{
  token: z.ZodString
  typ: z.ZodOptional<TokenType>
}> = z.object({
  token: z.string().min(1).max(8192),
  typ: tokenType.optional(),
})

/** Body of the server-only key rotation route. */
export const rotateKeysBody: z.ZodObject<{ revoke: z.ZodOptional<z.ZodBoolean> }> = z.object({
  revoke: z.boolean().optional(),
})

/** What the key rotation route takes. */
export type RotateKeysBody = z.infer<typeof rotateKeysBody>
/** What the sign route takes. */
export type SignBody = z.infer<typeof signBody>
/** What the verify route takes. */
export type VerifyBody = z.infer<typeof verifyBody>
