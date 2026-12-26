import { groupName, memberValues } from './group-input'
import { asObject, text } from './input'
import { type Operation, operationsOf } from './patch'
import { scimProblem } from './protocol'

/** What a group PatchOp asks for, before it is checked against the store. */
export interface GroupChange {
  displayName?: string
  externalId?: string | null
  /** A full new member list, when the patch replaces it. */
  members?: string[]
  readonly add: string[]
  readonly remove: string[]
  /** True when the patch takes every member out. */
  removeAll: boolean
}

const FILTERED = /^members\[\s*value\s+eq\s+"([^"]{1,255})"\s*\]$/i

function attribute(change: GroupChange, key: string, value: unknown, op: string): void {
  const name = key.replace(/^urn:ietf:params:scim:schemas:core:2\.0:Group:/i, '').toLowerCase()
  if (name === 'displayname') change.displayName = groupName(value)
  else if (name === 'externalid') change.externalId = text(value, 255)
  else if (name === 'members' && op === 'add') change.add.push(...memberValues(value))
  else if (name === 'members') change.members = memberValues(value)
}

function removal(change: GroupChange, path: string | null, value: unknown): void {
  const filtered = path ? FILTERED.exec(path.trim()) : null
  if (filtered?.[1]) change.remove.push(filtered[1])
  else if (path?.trim().toLowerCase() === 'members') {
    if (value === undefined || value === null) change.removeAll = true
    else change.remove.push(...memberValues(value))
  } else if (path?.trim().toLowerCase() === 'externalid') change.externalId = null
  else throw scimProblem('SCIM_INVALID_VALUE', 'Only members and externalId can be removed.')
}

function one(change: GroupChange, { op, path, value }: Operation): void {
  if (op === 'remove') removal(change, path, value)
  else if (op !== 'add' && op !== 'replace')
    throw scimProblem('SCIM_INVALID_SYNTAX', 'op must be add, replace or remove.')
  else if (path) attribute(change, path, value, op)
  else for (const [key, inner] of Object.entries(asObject(value))) attribute(change, key, inner, op)
}

/**
 * Reads a group PatchOp the way Okta and Microsoft Entra ID send it.
 * @throws AuthwardError SCIM_INVALID_SYNTAX, SCIM_INVALID_VALUE
 */
export function readGroupPatch(body: unknown): GroupChange {
  const change: GroupChange = { add: [], remove: [], removeAll: false }
  for (const operation of operationsOf(body)) one(change, operation)
  return change
}
