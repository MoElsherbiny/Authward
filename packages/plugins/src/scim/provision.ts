import {
  type EndpointContext,
  emitEvent,
  findUserByEmail,
  isUniqueViolation,
  removeCredentials,
  type User,
} from '@authward/core'
import { joinOrganization } from '../organization/membership'
import { organizationSettings } from '../organization/registry'
import { eq, findMember } from '../organization/service'
import type { ScimUserInput } from './input'
import { checkDomain, cutAccess, LINK_MODEL, linkByUserName, linkColumns } from './links'
import { scimProblem } from './protocol'
import type { ResolvedScim } from './settings'
import type { ScimTokenRow, ScimUserRow } from './types'
import { type Managed, taken, type UserRow } from './users'

type Row = Record<string, unknown>

/** The account to link: an existing verified one, or none. */
async function existingAccount(ctx: EndpointContext, email: string): Promise<UserRow | null> {
  const user = await findUserByEmail(ctx.context.store, email)
  // An unverified account may belong to someone who only typed the address. Never adopt it.
  if (user && !user.emailVerified) throw taken('An unverified account already uses this email.')
  return user
}

async function join(
  ctx: EndpointContext,
  settings: ResolvedScim,
  organizationId: string,
  userId: string,
): Promise<void> {
  const role = settings.defaultRole
  const limit = roomIn(ctx, settings)
  const { outcome } = await joinOrganization(ctx.context, { organizationId, userId, role, limit })
  if (outcome === 'full') throw full()
  if (outcome === 'added')
    await emitEvent(ctx, {
      type: 'organization.member-added',
      userId,
      detail: { organizationId, role, via: 'scim' },
    })
}

const full = () => scimProblem('SCIM_LIMIT', 'This organization has reached its member limit.')

const roomIn = (ctx: EndpointContext, settings: ResolvedScim): number =>
  settings.membershipLimit ?? organizationSettings(ctx.context).membershipLimit

/** Checked before anything is created, so a full organization leaves no stray account. */
async function checkRoom(ctx: EndpointContext, settings: ResolvedScim, organizationId: string) {
  const members = await ctx.context.store.count('member', eq({ organizationId }))
  if (members >= roomIn(ctx, settings)) throw full()
}

async function newUser(ctx: EndpointContext, input: ScimUserInput): Promise<User> {
  const created = await ctx.context.store.create<User & Row>('user', {
    name: input.displayName ?? input.email.split('@')[0] ?? input.email,
    email: input.email,
    emailVerified: true,
    image: null,
  })
  if (!created) throw scimProblem('SCIM_INVALID_VALUE', 'Creating the user was blocked.')
  await emitEvent(ctx, { type: 'user.created', userId: created.id, detail: { method: 'scim' } })
  return created
}

/**
 * Someone the directory removed is back. With the same `externalId` it is the same person. If
 * not, the address may have gone to someone new, so the old ways in are removed first.
 */
async function returning(
  ctx: EndpointContext,
  link: ScimUserRow,
  user: UserRow,
  input: ScimUserInput,
): Promise<UserRow> {
  const same = link.externalId !== null && link.externalId === input.externalId
  return same ? user : removeCredentials(ctx, user, 'reprovisioned')
}

/** Frees a userName held by a removed user, who keeps their row and stays blocked. */
async function freeUserName(ctx: EndpointContext, link: ScimUserRow): Promise<void> {
  await ctx.context.store.update(LINK_MODEL, eq({ id: link.id }), {
    userName: `${link.userName}#removed-${link.id}`,
  })
}

/** Revives the user's own link, or makes one. */
async function saveLink(
  ctx: EndpointContext,
  earlier: ScimUserRow | null,
  columns: Row,
): Promise<ScimUserRow> {
  const { store } = ctx.context
  const saved = earlier
    ? store.update<ScimUserRow & Row>(LINK_MODEL, eq({ id: earlier.id }), columns)
    : store.create<ScimUserRow & Row>(LINK_MODEL, columns)
  const link = await saved.catch((error: unknown) => {
    throw isUniqueViolation(error) ? taken('This user already exists.') : error
  })
  if (!link) throw scimProblem('SCIM_INVALID_VALUE', 'Saving the user was blocked.')
  return link
}

/**
 * Creates or links a user for the token's organization, and adds them as a member. A user
 * the directory deleted before comes back on their own link, whatever their userName is now,
 * and a userName that moved to someone else never brings back the person who had it.
 * @throws AuthwardError SCIM_INVALID_VALUE, SCIM_UNIQUENESS, SCIM_LIMIT
 */
export async function provision(
  ctx: EndpointContext,
  settings: ResolvedScim,
  token: ScimTokenRow,
  input: ScimUserInput,
): Promise<Managed> {
  const { organizationId } = token
  const { store } = ctx.context
  await checkDomain(ctx.context, organizationId, input.email)
  const named = await linkByUserName(ctx.context, organizationId, input.userName.toLowerCase())
  if (named && !named.removed) throw taken('A user with this userName already exists.')
  const existing = await existingAccount(ctx, input.email)
  const earlier = existing
    ? await store.findOne<ScimUserRow & Row>(
        LINK_MODEL,
        eq({ organizationId, userId: existing.id }),
      )
    : null
  if (earlier && !earlier.removed)
    throw taken('This user is already provisioned under another userName.')
  if (!existing || !(await findMember(ctx.context, organizationId, existing.id)))
    await checkRoom(ctx, settings, organizationId)
  if (named && named.id !== earlier?.id) await freeUserName(ctx, named)
  const known = existing && earlier ? await returning(ctx, earlier, existing, input) : existing
  const user = known ?? (await newUser(ctx, input))
  const columns = { ...linkColumns(input), active: input.active, removed: false }
  const link = await saveLink(ctx, earlier, { ...columns, organizationId, userId: user.id })
  await join(ctx, settings, organizationId, user.id)
  await emitEvent(ctx, {
    type: 'scim.user-provisioned',
    userId: user.id,
    detail: { organizationId },
  })
  if (!input.active) await cutAccess(ctx, link, 'scim.user-deactivated')
  return { link, user, owned: true }
}
