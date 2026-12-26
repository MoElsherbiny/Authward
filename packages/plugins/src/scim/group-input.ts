import { asObject, text } from './input'
import { scimProblem } from './protocol'

/** A group as the directory sends it. */
export interface ScimGroupInput {
  readonly displayName: string
  readonly externalId: string | null
  readonly members: string[]
}

/** The user ids in a SCIM `members` value: `[{ value: 'id' }, …]`. */
export function memberValues(value: unknown): string[] {
  if (value === undefined || value === null) return []
  const items = Array.isArray(value) ? value : [value]
  return items.map((item) => {
    const id = text(asObject(item).value, 255)
    if (!id) throw scimProblem('SCIM_INVALID_VALUE', 'Every member needs a value.')
    return id
  })
}

/** A checked display name. */
export function groupName(value: unknown): string {
  const name = text(value, 200)
  if (!name) throw scimProblem('SCIM_INVALID_VALUE', 'The group needs a displayName.')
  return name
}

/**
 * Reads a SCIM Group body.
 * @throws AuthwardError SCIM_INVALID_VALUE
 */
export function parseGroup(body: unknown): ScimGroupInput {
  const object = asObject(body)
  return {
    displayName: groupName(object.displayName),
    externalId: text(object.externalId, 255),
    members: memberValues(object.members),
  }
}
