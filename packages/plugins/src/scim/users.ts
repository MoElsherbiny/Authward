import {
  type AuthwardError,
  type EndpointContext,
  emitEvent,
  findUserByEmail,
  removeCredentials,
  type User,
} from '@authward/core'
import { eq } from '../organization/service'
import { leaveOrganization } from './access'
import { dropFromGroups } from './groups'
import { checkedEmail, type ScimUserInput } from './input'
import { checkDomain, cutAccess, LINK_MODEL, linkByUserName, linkColumns } from './links'
import { scimProblem } from './protocol'
import type { ResolvedScim } from './settings'
import type { ScimUserRow } from './types'

type Row = Record<string, unknown>

/** A link and the user it points to. */
export interface Managed {
  readonly link: ScimUserRow
  readonly user: User
  /** Whether the email is on a domain this organization verified. */
  readonly owned: boolean
}

/** Another user has this name or address. */
export const taken = (message: string): AuthwardError => scimProblem('SCIM_UNIQUENESS', message)

/** A user with every column. */
export type UserRow = User & Row

async function changeEmail(
  ctx: EndpointContext,
  settings: ResolvedScim,
  managed: Managed,
  email: string,
): Promise<Row> {
  if (!settings.allowEmailChange || email === managed.user.email) return {}
  await checkDomain(ctx.context, managed.link.organizationId, checkedEmail(email))
  const other = await findUserByEmail(ctx.context.store, email)
  if (other && other.id !== managed.user.id) throw taken('Another account already uses this email.')
  await ctx.context.sessions.revokeForUser(managed.user.id)
  await emitEvent(ctx, { type: 'email.changed', userId: managed.user.id, detail: { via: 'scim' } })
  return { email, emailVerified: true }
}

/** Writes the name and email. Off its domains a directory manages its link, not the account. */
async function changeAccount(
  ctx: EndpointContext,
  settings: ResolvedScim,
  managed: Managed,
  input: ScimUserInput,
): Promise<User> {
  if (!managed.owned) return managed.user
  const columns = {
    ...(await changeEmail(ctx, settings, managed, input.email)),
    ...(input.displayName ? { name: input.displayName } : {}),
  }
  if (Object.keys(columns).length === 0) return managed.user
  const where = eq({ id: managed.user.id })
  return (await ctx.context.store.update<UserRow>('user', where, columns)) ?? managed.user
}

/**
 * Applies a full or patched SCIM user to a managed user. Turning `active` off ends every
 * session at once and blocks sign-in until the directory turns it back on.
 * @throws AuthwardError SCIM_INVALID_VALUE, SCIM_UNIQUENESS
 */
export async function applyUser(
  ctx: EndpointContext,
  settings: ResolvedScim,
  managed: Managed,
  input: ScimUserInput,
): Promise<Managed> {
  const { link, owned } = managed
  const userName = input.userName.toLowerCase()
  if (userName !== link.userName) {
    const clash = await linkByUserName(ctx.context, link.organizationId, userName)
    if (clash && clash.id !== link.id) throw taken('A user with this userName already exists.')
  }
  const user = await changeAccount(ctx, settings, managed, input)
  const updated =
    (await ctx.context.store.update<ScimUserRow & Row>(LINK_MODEL, eq({ id: link.id }), {
      ...linkColumns(input),
      active: input.active,
    })) ?? link
  if (link.active && !input.active)
    await (owned ? cutAccess(ctx, updated, 'scim.user-deactivated') : detach(ctx, updated))
  if (!link.active && input.active)
    await emitEvent(ctx, {
      type: 'scim.user-reactivated',
      userId: link.userId,
      detail: { organizationId: link.organizationId },
    })
  return { link: updated, user, owned }
}

/** Ends only the membership of someone whose email left the organization's domains. */
async function detach(ctx: EndpointContext, link: ScimUserRow): Promise<void> {
  const { organizationId, userId } = link
  await leaveOrganization(ctx.context, organizationId, userId)
  await emitEvent(ctx, { type: 'scim.user-detached', userId, detail: { organizationId } })
}

/**
 * Deletes a user from the organization's directory: sessions end, the membership goes
 * (an owner's stays) and sign-in stays blocked. The account itself is kept. Someone whose
 * email is no longer on the organization's domains only loses the membership.
 */
export async function removeUser(
  ctx: EndpointContext,
  settings: ResolvedScim,
  { link, user, owned }: Managed,
): Promise<void> {
  const { organizationId, userId } = link
  await ctx.context.store.update(LINK_MODEL, eq({ id: link.id }), { active: false, removed: true })
  await dropFromGroups(ctx, organizationId, userId)
  if (!owned) return detach(ctx, link)
  await leaveOrganization(ctx.context, organizationId, userId)
  await cutAccess(ctx, link, 'scim.user-removed')
  if (settings.revokeCredentialsOnRemove)
    await removeCredentials(ctx, user as UserRow, 'deprovisioned')
}
