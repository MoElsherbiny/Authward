import { asObject } from './input'
import { scimProblem, URN } from './protocol'

type Json = Record<string, unknown>

const MAX_OPERATIONS = 50
const PREFIX = `${URN.user}:`.toLowerCase()
const EMAIL_VALUE = /^emails\[(?:type eq "work"|primary eq true)\]\.value$/

/** The path in lower case, without the core schema prefix. */
function normalPath(path: string): string {
  const lower = path.trim().toLowerCase()
  return lower.startsWith(PREFIX) ? lower.slice(PREFIX.length) : lower
}

function setEmail(user: Json, value: unknown): void {
  user.emails = [{ value, primary: true, type: 'work' }]
}

const SIMPLE: Record<string, string> = {
  active: 'active',
  username: 'userName',
  externalid: 'externalId',
  displayname: 'displayName',
}

/** Sets one attribute. Attributes Authward doesn't keep, such as `title`, are skipped. */
function setPath(user: Json, path: string, value: unknown): void {
  const key = normalPath(path)
  const simple = SIMPLE[key]
  if (simple) {
    user[simple] = value
    return
  }
  if (key.startsWith('name.')) {
    const name = { ...asObject(user.name) }
    const part = { givenname: 'givenName', familyname: 'familyName', formatted: 'formatted' }[
      key.slice(5)
    ]
    if (part) {
      name[part] = value
      user.name = name
      user.displayName = undefined
    }
    return
  }
  if (key === 'emails') user.emails = value
  else if (EMAIL_VALUE.test(key)) setEmail(user, value)
}

function removePath(user: Json, path: string): void {
  const key = normalPath(path)
  if (key === 'externalid') user.externalId = null
  if (key === 'displayname') user.displayName = null
}

export interface Operation {
  readonly op: string
  readonly path: string | null
  readonly value: unknown
}

export function operationsOf(body: unknown): Operation[] {
  const object = asObject(body)
  const schemas = Array.isArray(object.schemas) ? object.schemas : []
  if (!schemas.includes(URN.patch) || !Array.isArray(object.Operations))
    throw scimProblem('SCIM_INVALID_SYNTAX', 'Send a SCIM PatchOp with Operations.')
  if (object.Operations.length > MAX_OPERATIONS)
    throw scimProblem('SCIM_INVALID_VALUE', `Send at most ${MAX_OPERATIONS} operations.`)
  return object.Operations.map((raw) => {
    const item = asObject(raw)
    if (typeof item.op !== 'string')
      throw scimProblem('SCIM_INVALID_SYNTAX', 'Every operation needs an op.')
    return {
      op: item.op.toLowerCase(),
      path: typeof item.path === 'string' ? item.path : null,
      value: item.value,
    }
  })
}

function applyOne(user: Json, operation: Operation): void {
  const { op, path, value } = operation
  if (op === 'remove') {
    if (path) removePath(user, path)
    return
  }
  if (op !== 'add' && op !== 'replace')
    throw scimProblem('SCIM_INVALID_SYNTAX', 'op must be add, replace or remove.')
  if (path) {
    setPath(user, path, value)
    return
  }
  for (const [key, inner] of Object.entries(asObject(value))) setPath(user, key, inner)
}

/**
 * Applies a SCIM PatchOp (RFC 7644 section 3.5.2) to a user as SCIM JSON and returns the
 * new JSON. Only the attributes Authward keeps change.
 * @throws AuthwardError SCIM_INVALID_SYNTAX, SCIM_INVALID_VALUE
 */
export function applyPatch(current: Json, body: unknown): Json {
  const user: Json = structuredClone(current)
  for (const operation of operationsOf(body)) applyOne(user, operation)
  return user
}
