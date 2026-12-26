import { fetchList, post, type UiClient } from '../client'
import { baseOf, createEngine } from '../flow'
import { createList, type ListBase, listBaseOf } from '../list'
import type { FlowBase } from '../types'
import { email, type Rule, required } from '../validate'
import { safeLogo } from './organization'

/** The roles offered by default. Pass your own when you defined custom roles. */
export const DEFAULT_ROLES: readonly string[] = ['member', 'admin', 'owner']

/** A member as the members list shows it. */
export interface MemberItem {
  readonly id: string
  readonly userId: string
  readonly role: string
  readonly name: string
  readonly email: string
  readonly image: string | null
  /** Whether this row is the signed-in user. */
  readonly self: boolean
}

/** Lists an organization's members and changes their roles. */
export interface MembersFlow extends ListBase<MemberItem> {
  readonly updateRole: (memberId: string, role: string) => Promise<boolean>
  /** Removes another member. To remove yourself, use `leave`. */
  readonly remove: (memberId: string) => Promise<boolean>
  /** Leaves the organization. */
  readonly leave: () => Promise<boolean>
}

interface RawMember {
  readonly id: string
  readonly userId: string
  readonly role: string
  readonly user: { readonly name: string; readonly email: string; readonly image: string | null }
}

/** Settings shared by the organization screens. */
export interface OrganizationOptions {
  /** The organization to manage. Default: the session's open one. */
  readonly organizationId?: string | undefined
  /** The roles people can be given. Default: {@link DEFAULT_ROLES}. */
  readonly roles?: readonly string[] | undefined
}

const scoped = (options: OrganizationOptions): { organizationId?: string } =>
  options.organizationId === undefined ? {} : { organizationId: options.organizationId }

/** A rule that only lets through one of the offered roles. */
export function roleRule(roles: readonly string[]): Rule {
  return (value) => (roles.includes(value) ? null : 'fields.invalidRole')
}

/** The roles to offer for a member, with the one they have even when it isn't in the list. */
export function rolesFor(roles: readonly string[], current: string): readonly string[] {
  return roles.includes(current) ? roles : [current, ...roles]
}

/** Creates the members flow. The server decides who may change what; this only asks. */
export function membersFlow(
  client: UiClient,
  options: OrganizationOptions & { readonly currentUserId?: string | null | undefined } = {},
): MembersFlow {
  const roles = options.roles ?? DEFAULT_ROLES
  const engine = createList<MemberItem>(async () => {
    const result = await fetchList<RawMember>(client, '/organization/list-members', scoped(options))
    if (result.error) return result
    const items = result.data.map((row) => ({
      id: row.id,
      userId: row.userId,
      role: row.role,
      name: row.user.name,
      email: row.user.email,
      image: safeLogo(row.user.image),
      self: row.userId === options.currentUserId,
    }))
    return { data: items, error: null }
  })
  const updateRole = (memberId: string, role: string): Promise<boolean> => {
    if (!roles.includes(role)) {
      engine.fail('fields.invalidRole')
      return Promise.resolve(false)
    }
    const body = { ...scoped(options), memberId, role }
    return engine.act(memberId, () => post(client, '/organization/update-member-role', body), {
      notice: 'notices.roleChanged',
    })
  }
  const remove = (memberId: string): Promise<boolean> => {
    if (engine.get().items.find((item) => item.id === memberId)?.self) {
      engine.fail('errors.removeSelf')
      return Promise.resolve(false)
    }
    const body = { ...scoped(options), memberIdOrEmail: memberId }
    return engine.act(memberId, () => post(client, '/organization/remove-member', body), {
      notice: 'notices.memberRemoved',
    })
  }
  const leave = (): Promise<boolean> =>
    engine.act('self', () => post(client, '/organization/leave', scoped(options)), {
      notice: 'notices.leftOrganization',
      reload: false,
    })
  return { ...listBaseOf(engine), updateRole, remove, leave }
}

/** A pending invitation as the list shows it. */
export interface InvitationItem {
  readonly id: string
  readonly email: string
  readonly role: string
  readonly expiresAt: Date | null
}

/** Lists pending invitations and cancels them. */
export interface InvitationsFlow extends ListBase<InvitationItem> {
  readonly cancel: (invitationId: string) => Promise<boolean>
}

interface RawInvitation {
  readonly id: string
  readonly email: string
  readonly role: string
  readonly status: string
  readonly expiresAt: string | Date
}

/** Creates the pending-invitations flow. Accepted, rejected and canceled ones are hidden. */
export function invitationsFlow(
  client: UiClient,
  options: OrganizationOptions = {},
): InvitationsFlow {
  const engine = createList<InvitationItem>(async () => {
    const result = await fetchList<RawInvitation>(
      client,
      '/organization/list-invitations',
      scoped(options),
    )
    if (result.error) return result
    const items = result.data
      .filter((row) => row.status === 'pending')
      .map((row) => {
        const expires = new Date(row.expiresAt)
        return {
          id: row.id,
          email: row.email,
          role: row.role,
          expiresAt: Number.isNaN(expires.getTime()) ? null : expires,
        }
      })
    return { data: items, error: null }
  })
  const cancel = (invitationId: string): Promise<boolean> =>
    engine.act(
      invitationId,
      () => post(client, '/organization/cancel-invitation', { invitationId }),
      {
        notice: 'notices.invitationCanceled',
      },
    )
  return { ...listBaseOf(engine), cancel }
}

/** The fields of the invite form. */
export type InviteMemberField = 'email' | 'role'

/** Invites someone by email. The form empties after each invitation. */
export interface InviteMemberFlow extends FlowBase<InviteMemberField, 'form'> {
  readonly roles: readonly string[]
  readonly submit: () => Promise<boolean>
}

/** Creates the invite form flow. The role starts at the first offered role. */
export function inviteMemberFlow(
  client: UiClient,
  options: OrganizationOptions = {},
): InviteMemberFlow {
  const roles = options.roles ?? DEFAULT_ROLES
  const engine = createEngine<InviteMemberField, 'form'>('form', {
    email: '',
    role: roles[0] ?? 'member',
  })
  const submit = (): Promise<boolean> =>
    engine.run({ rules: { email: [required, email], role: [roleRule(roles)] } }, async () => {
      const { values } = engine.get()
      const body = {
        ...scoped(options),
        email: values.email.trim().toLowerCase(),
        role: values.role,
      }
      const result = await post(client, '/organization/invite-member', body)
      if (result.error) return { error: result.error }
      return { notice: 'notices.invitationSent', clear: ['email'] }
    })
  return { ...baseOf(engine), roles, submit }
}
