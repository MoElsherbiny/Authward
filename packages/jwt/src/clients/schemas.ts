import { z } from 'zod'
import { MAX_OVERLAP } from '../secrets'

const clientId = z.string().min(1).max(255)
const name = z.string().trim().min(1).max(100)
type Scopes = z.ZodArray<z.ZodString>
const scopes: Scopes = z.array(z.string().min(1).max(64)).max(100)
const resources: Scopes = z.array(z.string().min(1).max(255)).max(20)

/** Body of the server-only create route. */
export const createClientBody: z.ZodObject<{
  name: z.ZodString
  scopes: z.ZodOptional<Scopes>
  resources: z.ZodOptional<Scopes>
  expiresIn: z.ZodOptional<z.ZodNumber>
}> = z.object({
  name,
  scopes: scopes.optional(),
  resources: resources.optional(),
  // Seconds until the client stops working. Leave out for no end date.
  expiresIn: z
    .number()
    .int()
    .min(60)
    .max(5 * 365 * 86_400)
    .optional(),
})

/** Body of the server-only update route. */
export const updateClientBody: z.ZodObject<{
  clientId: z.ZodString
  name: z.ZodOptional<z.ZodString>
  scopes: z.ZodOptional<Scopes>
  resources: z.ZodOptional<Scopes>
  disabled: z.ZodOptional<z.ZodBoolean>
}> = z.object({
  clientId,
  name: name.optional(),
  scopes: scopes.optional(),
  resources: resources.optional(),
  disabled: z.boolean().optional(),
})

/** Body of the routes that name one client. */
export const clientIdBody: z.ZodObject<{ clientId: z.ZodString }> = z.object({ clientId })

/** Body of the server-only secret rotation route. */
export const rotateSecretBody: z.ZodObject<{
  clientId: z.ZodString
  overlap: z.ZodOptional<z.ZodNumber>
}> = z.object({
  clientId,
  // Seconds the old secret keeps working too. Leave out to stop it at once.
  overlap: z.number().int().min(0).max(MAX_OVERLAP).optional(),
})

/** What the secret rotation route takes. */
export type RotateSecretBody = z.infer<typeof rotateSecretBody>
/** What the create route takes. */
export type CreateClientBody = z.infer<typeof createClientBody>
/** What the update route takes. */
export type UpdateClientBody = z.infer<typeof updateClientBody>
/** What the delete route takes. */
export type ClientIdBody = z.infer<typeof clientIdBody>
