import {
  type AuthUIValue,
  DEFAULT_ROLES,
  type InvitationItem,
  invitationsFlow,
  inviteMemberFlow,
  type MemberItem,
  membersFlow,
} from '@authward/ui-core'
import h from '@solidjs/h'
import { type Element as SolidElement, untrack } from 'solid-js'
import { keyed, useAuthUI } from '../context'
import { ConfirmButton, formatDate, listItem, listStatusLine } from '../list-parts'
import { Messages } from '../messages'
import { avatar, roleLabel, Select } from '../org-parts'
import { Button, Card, Field, Form } from '../primitives'
import { RolePicker } from '../role-picker'
import { useFlowState, useListState } from '../use-flow'

/** Settings for {@link OrganizationMembers}. */
export interface OrganizationMembersProps {
  /** The organization to manage. Defaults to the session's open one. */
  readonly organizationId?: string | undefined
  /** The signed-in user's id, so their own row offers "Leave" instead of "Remove". */
  readonly currentUserId?: string | null | undefined
  /** The roles to offer. Defaults to member, admin and owner. */
  readonly roles?: readonly string[] | undefined
  /** Hide the invite form, such as for people who can't invite. */
  readonly canInvite?: boolean | undefined
  /** Runs after the user leaves the organization. Through `h`, give it an argument. */
  readonly onLeave?: ((event?: unknown) => void) | undefined
}

/** Settings for {@link InviteMember}. */
export interface InviteMemberProps {
  /** The organization to invite to. Defaults to the session's open one. */
  readonly organizationId?: string | undefined
  /** The roles to offer. Defaults to member, admin and owner. */
  readonly roles?: readonly string[] | undefined
  /** Runs after an invitation is sent. */
  readonly onSent?: ((event?: unknown) => void) | undefined
}

function InviteMemberScreen(props: InviteMemberProps): SolidElement {
  const ui = useAuthUI()
  const { organizationId, roles } = props
  const flow = inviteMemberFlow(untrack(ui).client, { organizationId, roles })
  const state = useFlowState(flow)
  const t: AuthUIValue['t'] = (key, values) => ui().t(key, values)
  const submit = (): void => {
    void flow.submit().then((done) => done && props.onSent?.(undefined))
  }
  return h(Form, { onSubmit: (_event: unknown) => submit() }, [
    h('h3', { class: () => ui().cx('label') }, () => t('titles.inviteMember')),
    h(Messages, { error: () => state().error, notice: () => state().notice }),
    h(Field, {
      label: () => t('labels.email'),
      type: 'email',
      inputMode: 'email',
      autoComplete: 'off',
      name: 'invite-email',
      value: () => state().values.email,
      error: () => state().fieldErrors.email,
      onChange: (value: string) => flow.setField('email', value),
    }),
    h(Select, {
      label: () => t('labels.role'),
      value: () => state().values.role,
      options: () => flow.roles.map((role) => ({ value: role, label: roleLabel(t, role) })),
      onChange: (value: string) => flow.setField('role', value),
    }),
    h(Button, { busy: () => state().status === 'submitting' }, () => t('actions.invite')),
  ]) as unknown as SolidElement
}

/** Invites someone to an organization by email. */
export const InviteMember: (props: InviteMemberProps) => SolidElement = keyed(
  InviteMemberScreen,
  (props) => [props.organizationId, props.roles],
)

function OrganizationMembersScreen(props: OrganizationMembersProps): SolidElement {
  const ui = useAuthUI()
  const { client } = untrack(ui)
  const options = { organizationId: props.organizationId, roles: props.roles }
  const members = membersFlow(client, { ...options, currentUserId: props.currentUserId })
  const invitations = invitationsFlow(client, options)
  const people = useListState(members)
  const sent = useListState(invitations)
  const t: AuthUIValue['t'] = (key, values) => ui().t(key, values)
  const memberRow = (item: MemberItem): unknown => {
    const pending = people().pending
    const locked = pending !== null
    return listItem(
      ui,
      h('span', { class: 'ag-row' }, [
        avatar({ name: item.name, email: item.email, image: item.image }),
        item.self ? `${item.name} (${t('labels.you')})` : item.name,
      ]),
      item.email,
      [
        h(RolePicker, {
          item,
          roles: props.roles ?? DEFAULT_ROLES,
          locked,
          busy: pending === item.id,
          onSave: (role: string) => members.updateRole(item.id, role),
        }),
        item.self
          ? h(ConfirmButton, {
              label: t('actions.leave'),
              busy: pending === 'self',
              disabled: locked,
              onConfirm: (_event: unknown) =>
                void members.leave().then((done) => done && props.onLeave?.(undefined)),
            })
          : h(ConfirmButton, {
              label: t('actions.remove'),
              busy: pending === item.id,
              disabled: locked,
              onConfirm: (_event: unknown) => void members.remove(item.id),
            }),
      ],
    )
  }
  const invitationRow = (item: InvitationItem): unknown => {
    const pending = sent().pending
    const expires = t('labels.expires', { date: formatDate(ui().locale.code, item.expiresAt) })
    return listItem(ui, item.email, `${roleLabel(t, item.role)} · ${expires}`, [
      h(ConfirmButton, {
        label: t('actions.cancel'),
        busy: pending === item.id,
        disabled: pending !== null,
        onConfirm: (_event: unknown) => void invitations.cancel(item.id),
      }),
    ])
  }
  return h(Card, { title: () => t('titles.members'), step: 'members' }, () =>
    h('div', { class: () => ui().cx('form') }, [
      listStatusLine(ui, people),
      h('ul', { class: 'ag-list' }, () => people().items.map(memberRow)),
      props.canInvite === false
        ? null
        : h(InviteMember, { ...options, onSent: (_event: unknown) => void invitations.load() }),
      h('h3', { class: () => ui().cx('label') }, () => t('titles.invitations')),
      listStatusLine(ui, sent),
      () =>
        sent().status === 'ready' && sent().items.length === 0
          ? h('p', { class: () => ui().cx('hint') }, t('labels.noInvitations'))
          : null,
      h('ul', { class: 'ag-list' }, () => sent().items.map(invitationRow)),
    ]),
  ) as unknown as SolidElement
}

/**
 * Manages an organization's people: change roles, remove members, leave, invite by email
 * and cancel pending invitations. The server checks every permission; these controls only
 * save a round trip.
 */
export const OrganizationMembers: (props: OrganizationMembersProps) => SolidElement = keyed(
  OrganizationMembersScreen,
  (props) => [props.organizationId, props.currentUserId, props.roles],
)
