import {
  type AuthContext,
  AuthwardError,
  type DataStore,
  emitEvent,
  isAuthwardError,
} from '@authward/core'
import { eq, findMember, isOwner, type ResolvedOrganization } from './service'
import type { Member } from './types'

type Row = Record<string, unknown>

/** People who were removed or left, so automatic joins don't bring them back. */
export const EXCLUSION_MODEL = 'membershipExclusion'

/**
 * Runs work on an organization's members one at a time. Writing to the organization's row
 * makes other transactions wait for this one, so a count read inside stays true until the
 * write that depends on it. A database without transactions gives no such promise.
 */
export function withOrganization<T>(
  context: AuthContext,
  organizationId: string,
  work: (store: DataStore) => Promise<T>,
): Promise<T> {
  return context.store.transaction(async (store) => {
    await store.updateMany('organization', eq({ id: organizationId }), {})
    return work(store)
  })
}

/** How many members hold the creator role. */
export async function ownerCount(
  store: DataStore,
  settings: ResolvedOrganization,
  organizationId: string,
): Promise<number> {
  const members = await store.findMany<Member & Row>('member', {
    where: [
      ...eq({ organizationId }),
      { field: 'role', value: settings.creatorRole, operator: 'contains' },
    ],
  })
  return members.filter((member) => isOwner(settings, member.role)).length
}

/** Whether someone joined, and why not when they didn't. */
export type JoinOutcome = 'added' | 'exists' | 'full' | 'excluded'

/** Who joins, and how. */
export interface JoinInput {
  readonly organizationId: string
  readonly userId: string
  readonly role: string
  /** Most members the organization may have. */
  readonly limit: number
  /** True when nobody asked for it, such as a join by email domain or SSO. */
  readonly automatic?: boolean
}

/** The result of {@link joinOrganization}. */
export interface Joined {
  readonly outcome: JoinOutcome
  readonly member: Member | null
}

async function addMember(store: DataStore, input: JoinInput): Promise<Joined> {
  const { organizationId, userId, role } = input
  const who = eq({ organizationId, userId })
  const existing = await store.findOne<Member & Row>('member', who)
  if (existing) return { outcome: 'exists', member: existing }
  if (input.automatic && (await store.findOne(EXCLUSION_MODEL, who)))
    return { outcome: 'excluded', member: null }
  if ((await store.count('member', eq({ organizationId }))) >= input.limit)
    return { outcome: 'full', member: null }
  const member = await store.create<Member & Row>('member', { organizationId, userId, role })
  if (!member) throw new AuthwardError('FORBIDDEN')
  await store.deleteMany(EXCLUSION_MODEL, who)
  return { outcome: 'added', member }
}

/**
 * Adds a user to an organization, up to its member limit. Someone who was removed or left
 * only comes back when a person or a directory adds them, never by an automatic join.
 */
export async function joinOrganization(context: AuthContext, input: JoinInput): Promise<Joined> {
  try {
    return await withOrganization(context, input.organizationId, (store) => addMember(store, input))
  } catch (error) {
    // Another request added them first, on a database that runs both at once.
    if (!isAuthwardError(error) || error.code !== 'CONFLICT') throw error
    const member = await findMember(context, input.organizationId, input.userId)
    if (!member) throw error
    return { outcome: 'exists', member }
  }
}

/** Says why an automatic join added nobody, since the person sees no error. */
export async function reportSkippedJoin(
  context: AuthContext,
  input: { readonly organizationId: string; readonly userId: string; readonly via: string },
  outcome: JoinOutcome,
): Promise<void> {
  if (outcome !== 'full' && outcome !== 'excluded') return
  const { organizationId, userId, via } = input
  const reason = outcome === 'full' ? 'member-limit' : 'removed-before'
  if (outcome === 'full')
    context.logger.warn('organization: the member limit stopped a join', { organizationId, via })
  await emitEvent(
    { context },
    { type: 'organization.join-skipped', userId, detail: { organizationId, via, reason } },
  )
}

/** The organizations where this user is the only owner, with how many members each has. */
export async function solelyOwned(
  store: DataStore,
  settings: ResolvedOrganization,
  userId: string,
): Promise<{ readonly id: string; readonly name: string; readonly members: number }[]> {
  const mine = await store.findMany<Member & Row>('member', { where: eq({ userId }) })
  const found: { id: string; name: string; members: number }[] = []
  for (const { organizationId, role } of mine) {
    if (!isOwner(settings, role)) continue
    if ((await ownerCount(store, settings, organizationId)) > 1) continue
    const organization = await store.findOne<{ name: string } & Row>(
      'organization',
      eq({ id: organizationId }),
    )
    const members = await store.count('member', eq({ organizationId }))
    if (organization) found.push({ id: organizationId, name: organization.name, members })
  }
  return found
}
