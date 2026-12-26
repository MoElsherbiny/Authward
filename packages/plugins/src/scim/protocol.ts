import { AuthwardError, type EndpointContext, isAuthwardError } from '@authward/core'

/** SCIM schema URNs (RFC 7643, RFC 7644). */
export const URN = {
  user: 'urn:ietf:params:scim:schemas:core:2.0:User',
  group: 'urn:ietf:params:scim:schemas:core:2.0:Group',
  list: 'urn:ietf:params:scim:api:messages:2.0:ListResponse',
  patch: 'urn:ietf:params:scim:api:messages:2.0:PatchOp',
  error: 'urn:ietf:params:scim:api:messages:2.0:Error',
  config: 'urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig',
  resourceType: 'urn:ietf:params:scim:schemas:core:2.0:ResourceType',
  schema: 'urn:ietf:params:scim:schemas:core:2.0:Schema',
} as const

/** SCIM problems, as the `scimType` the protocol names, with their status. */
const PROBLEMS = {
  SCIM_UNAUTHORIZED: { status: 401, scimType: null },
  SCIM_NOT_FOUND: { status: 404, scimType: null },
  SCIM_INVALID_VALUE: { status: 400, scimType: 'invalidValue' },
  SCIM_INVALID_SYNTAX: { status: 400, scimType: 'invalidSyntax' },
  SCIM_INVALID_FILTER: { status: 400, scimType: 'invalidFilter' },
  SCIM_UNIQUENESS: { status: 409, scimType: 'uniqueness' },
  SCIM_LIMIT: { status: 403, scimType: null },
} as const

/** One SCIM problem code. */
export type ScimProblem = keyof typeof PROBLEMS

/** An {@link AuthwardError} that the SCIM routes send in the SCIM error format. */
export function scimProblem(code: ScimProblem, message: string): AuthwardError {
  return new AuthwardError(code, { status: PROBLEMS[code].status, message })
}

const HEADERS = { 'content-type': 'application/scim+json; charset=utf-8' } as const

/** A SCIM response. A `null` body sends 204 with no content. */
export function scimJson(body: unknown, status = 200, location?: string): Response {
  if (body === null) return new Response(null, { status: 204 })
  const headers = new Headers(HEADERS)
  if (location) headers.set('location', location)
  return new Response(JSON.stringify(body), { status, headers })
}

function problemOf(error: unknown): { status: number; detail: string; scimType: string | null } {
  if (isAuthwardError(error)) {
    const known = Object.hasOwn(PROBLEMS, error.code)
      ? PROBLEMS[error.code as ScimProblem]
      : undefined
    const status = error.status >= 400 && error.status < 600 ? error.status : 400
    if (status >= 500) return { status, detail: 'Internal error.', scimType: null }
    return { status, detail: error.message, scimType: known?.scimType ?? null }
  }
  return { status: 500, detail: 'Internal error.', scimType: null }
}

/** The SCIM error body for any thrown value. Internal details never leave the server. */
export function scimErrorResponse(ctx: EndpointContext, error: unknown): Response {
  const problem = problemOf(error)
  if (problem.status >= 500) ctx.context.logger.error('scim: request failed', { error })
  return scimJson(
    {
      schemas: [URN.error],
      status: String(problem.status),
      detail: problem.detail,
      ...(problem.scimType ? { scimType: problem.scimType } : {}),
    },
    problem.status,
  )
}

/** Runs a SCIM handler and answers every failure in the SCIM error format. */
export async function scimRun(
  ctx: EndpointContext,
  handler: () => Promise<Response>,
): Promise<Response> {
  try {
    return await handler()
  } catch (error) {
    return scimErrorResponse(ctx, error)
  }
}
