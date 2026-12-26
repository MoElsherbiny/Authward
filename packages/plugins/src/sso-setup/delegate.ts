import {
  AuthwardError,
  type EndpointContext,
  type ErrorIssue,
  type StandardSchemaV1,
} from '@authward/core'
import { setupError } from './errors'

/** Whether a plugin is installed. */
export function hasPlugin(ctx: EndpointContext, id: string): boolean {
  return ctx.context.resolved.plugins.some((plugin) => plugin.id === id)
}

/** Validates a body against a Standard Schema, raising `VALIDATION_ERROR` on issues. */
export async function validateBody<T>(
  schema: StandardSchemaV1<unknown, T>,
  body: unknown,
): Promise<T> {
  const result = await schema['~standard'].validate(body)
  if (result.issues !== undefined) {
    const issues: ErrorIssue[] = result.issues.map((issue) => ({
      path: [
        'body',
        ...(issue.path ?? []).map((part) => String(typeof part === 'object' ? part.key : part)),
      ],
      message: issue.message,
    }))
    throw new AuthwardError('VALIDATION_ERROR', { issues })
  }
  return result.value
}

/**
 * Runs another plugin's endpoint with a body the portal built, after that endpoint's own
 * schema checks it. The portal always sets `organizationId` from the link, so whatever the
 * caller sent for it is replaced, and every limit and check of the SSO and SCIM plugins
 * applies unchanged.
 * @throws AuthwardError SSO_SETUP_NOT_FOUND when the plugin or route is missing
 */
export async function runPluginEndpoint<R>(
  ctx: EndpointContext,
  pluginId: string,
  name: string,
  body: Record<string, unknown>,
): Promise<R> {
  const plugin = ctx.context.resolved.plugins.find((item) => item.id === pluginId)
  const endpoint = plugin?.endpoints?.[name]
  if (!endpoint?.config.body) throw setupError('SSO_SETUP_NOT_FOUND')
  const value = await validateBody(endpoint.config.body, body)
  return (await endpoint.run({ ...ctx, body: value, query: undefined })) as R
}
