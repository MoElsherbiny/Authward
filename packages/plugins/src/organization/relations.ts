import type { AuthContext } from '@authward/core'
import { eq } from './service'
import type { RelationRules, TeamMember } from './types'

type Row = Record<string, unknown>

/**
 * Every relation that grants `relation` on `objectType`, itself included. With
 * `{ document: { viewer: ['editor'], editor: ['owner'] } }`, viewer is granted by viewer,
 * editor and owner.
 */
export function relationsGranting(
  rules: RelationRules,
  objectType: string,
  relation: string,
): string[] {
  const byRelation = Object.hasOwn(rules, objectType) ? rules[objectType] : undefined
  const found = new Set([relation])
  const queue = [relation]
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    const implied = byRelation && Object.hasOwn(byRelation, next) ? byRelation[next] : undefined
    for (const other of implied ?? [])
      if (!found.has(other)) {
        found.add(other)
        queue.push(other)
      }
  }
  return [...found]
}

/** What {@link holdsRelation} checks. */
export interface RelationCheck {
  readonly organizationId: string
  readonly userId: string
  readonly objectType: string
  readonly objectId: string
  readonly relation: string
}

/** Whether a user holds a relation on an object, directly or through one of their teams. */
export async function holdsRelation(
  context: AuthContext,
  rules: RelationRules,
  check: RelationCheck,
): Promise<boolean> {
  const { organizationId, userId, objectType, objectId } = check
  const relations = relationsGranting(rules, objectType, check.relation)
  const teams = await context.store.findMany<TeamMember & Row>('teamMember', {
    where: eq({ organizationId, userId }),
    limit: 1000,
  })
  const subjects = new Set([`user:${userId}`, ...teams.map((team) => `team:${team.teamId}`)])
  const rows = await context.store.findMany<{ subjectType: string; subjectId: string }>(
    'relationship',
    {
      where: [
        ...eq({ organizationId, objectType, objectId }),
        { field: 'relation', value: relations, operator: 'in' },
      ],
      limit: 5000,
    },
  )
  return rows.some((row) => subjects.has(`${row.subjectType}:${row.subjectId}`))
}
