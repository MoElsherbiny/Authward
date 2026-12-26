import {
  DEFAULT_ROLES,
  invitationsFlow,
  inviteMemberFlow,
  type MemberItem,
  membersFlow,
} from '@authward/ui-core'
import { type DefineSetupFnComponent, h } from 'vue'
import { defineScreen, useAuthUI } from '../context'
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
  /** Runs after the user leaves the organization. */
  readonly onLeave?: (() => void) | undefined
}

/** Settings for {@link InviteMember}. */
export interface InviteMemberProps {
  /** The organization to invite to. Defaults to the session's open one. */
  readonly organizationId?: string | undefined
  /** The roles to offer. Defaults to member, admin and owner. */
  readonly roles?: readonly string[] | undefined
  /** Runs after an invitation is sent. */
  readonly onSent?: (() => void) | undefined
}

/** Invites someone to an organization by email. */
export const InviteMember: DefineSetupFnComponent<InviteMemberProps> =
  defineScreen<InviteMemberProps>(
    (props) => {
      const ui = useAuthUI()
      const { organizationId, roles } = props
      const flow = inviteMemberFlow(ui.value.client, { organizationId, roles })
      const state = useFlowState(flow)
      const submit = (): void => {
        void flow.submit().then((done) => done && props.onSent?.())
      }
      return () => {
        const { t, cx } = ui.value
        const current = state.value
        return h(Form, { onSubmit: submit }, () => [
          h('h3', { class: cx('label') }, t('titles.inviteMember')),
          h(Messages, { error: current.error, notice: current.notice }),
          h(Field, {
            label: t('labels.email'),
            type: 'email',
            inputMode: 'email',
            autoComplete: 'off',
            name: 'invite-email',
            value: current.values.email,
            error: current.fieldErrors.email,
            onChange: (value: string) => flow.setField('email', value),
          }),
          h(Select, {
            label: t('labels.role'),
            value: current.values.role,
            options: flow.roles.map((role) => ({ value: role, label: roleLabel(t, role) })),
            onChange: (value: string) => flow.setField('role', value),
          }),
          h(Button, { busy: current.status === 'submitting' }, () => t('actions.invite')),
        ])
      }
    },
    {
      name: 'InviteMember',
      props: ['organizationId', 'roles', 'onSent'],
      settings: ({ organizationId, roles }) => [organizationId, roles],
    },
  )

/**
 * Manages an organization's people: change roles, remove members, leave, invite by email
 * and cancel pending invitations. The server checks every permission; these controls only
 * save a round trip.
 */
export const OrganizationMembers: DefineSetupFnComponent<OrganizationMembersProps> =
  defineScreen<OrganizationMembersProps>(
    (props) => {
      const ui = useAuthUI()
      const { client } = ui.value
      const options = { organizationId: props.organizationId, roles: props.roles }
      const members = membersFlow(client, { ...options, currentUserId: props.currentUserId })
      const invitations = invitationsFlow(client, options)
      const list = useListState(members)
      const pending = useListState(invitations)
      return () => {
        const { t, locale } = ui.value
        const people = list.value
        const sent = pending.value
        const roles = props.roles ?? DEFAULT_ROLES
        const locked = people.pending !== null
        const row = (item: MemberItem) =>
          listItem(
            ui.value,
            item.id,
            h('span', { class: 'ag-row' }, [
              avatar({ name: item.name, email: item.email, image: item.image }),
              item.self ? `${item.name} (${t('labels.you')})` : item.name,
            ]),
            item.email,
            [
              h(RolePicker, {
                item,
                roles,
                locked,
                busy: people.pending === item.id,
                onSave: (role: string) => members.updateRole(item.id, role),
              }),
              item.self
                ? h(ConfirmButton, {
                    label: t('actions.leave'),
                    busy: people.pending === 'self',
                    disabled: locked,
                    onConfirm: () => void members.leave().then((done) => done && props.onLeave?.()),
                  })
                : h(ConfirmButton, {
                    label: t('actions.remove'),
                    busy: people.pending === item.id,
                    disabled: locked,
                    onConfirm: () => void members.remove(item.id),
                  }),
            ],
          )
        return h(Card, { title: t('titles.members'), step: 'members' }, () =>
          h('div', { class: ui.value.cx('form') }, [
            ...listStatusLine(ui.value, people),
            h('ul', { class: 'ag-list' }, people.items.map(row)),
            props.canInvite === false
              ? null
              : h(InviteMember, { ...options, onSent: () => void invitations.load() }),
            h('h3', { class: ui.value.cx('label') }, t('titles.invitations')),
            ...listStatusLine(ui.value, sent),
            sent.status === 'ready' && sent.items.length === 0
              ? h('p', { class: ui.value.cx('hint') }, t('labels.noInvitations'))
              : null,
            h(
              'ul',
              { class: 'ag-list' },
              sent.items.map((item) =>
                listItem(
                  ui.value,
                  item.id,
                  item.email,
                  `${roleLabel(t, item.role)} · ${t('labels.expires', {
                    date: formatDate(locale.code, item.expiresAt),
                  })}`,
                  [
                    h(ConfirmButton, {
                      label: t('actions.cancel'),
                      busy: sent.pending === item.id,
                      disabled: sent.pending !== null,
                      onConfirm: () => void invitations.cancel(item.id),
                    }),
                  ],
                ),
              ),
            ),
          ]),
        )
      }
    },
    {
      name: 'OrganizationMembers',
      props: ['organizationId', 'currentUserId', 'roles', 'canInvite', 'onLeave'],
      settings: (props) => [props.organizationId, props.currentUserId, props.roles],
    },
  )
