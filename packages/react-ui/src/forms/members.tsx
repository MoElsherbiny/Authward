import {
  DEFAULT_ROLES,
  invitationsFlow,
  inviteMemberFlow,
  type MemberItem,
  membersFlow,
  rolesFor,
} from '@authward/ui-core'
import { type ReactNode, useState } from 'react'
import { useAuthUI } from '../context'
import { ConfirmButton, formatDate, ListItem, ListStatusLine } from '../list-parts'
import { Avatar, roleLabel, Select } from '../org-parts'
import { Button, Card, Field, Form, Messages, Stack } from '../primitives'
import { useFlowInstance, useFlowState, useListState } from '../use-flow'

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
export function InviteMember(props: InviteMemberProps): ReactNode {
  const { client, t, cx } = useAuthUI()
  const { organizationId, roles, onSent } = props
  const flow = useFlowInstance(
    () => inviteMemberFlow(client, { organizationId, roles }),
    organizationId,
    roles,
  )
  const state = useFlowState(flow)
  return (
    <Form onSubmit={() => void flow.submit().then((done) => done && onSent?.())}>
      <h3 className={cx('label')}>{t('titles.inviteMember')}</h3>
      <Messages error={state.error} notice={state.notice} />
      <Field
        label={t('labels.email')}
        type="email"
        inputMode="email"
        autoComplete="off"
        name="invite-email"
        value={state.values.email}
        error={state.fieldErrors.email}
        onChange={(value) => flow.setField('email', value)}
      />
      <Select
        label={t('labels.role')}
        value={state.values.role}
        options={flow.roles.map((role) => ({ value: role, label: roleLabel(t, role) }))}
        onChange={(value) => flow.setField('role', value)}
      />
      <Button busy={state.status === 'submitting'}>{t('actions.invite')}</Button>
    </Form>
  )
}

/** A role picker that changes nothing until "Save", so browsing with the keyboard is safe. */
function RolePicker(props: {
  readonly item: MemberItem
  readonly roles: readonly string[]
  readonly locked: boolean
  readonly busy: boolean
  readonly onSave: (role: string) => Promise<boolean>
}): ReactNode {
  const { t } = useAuthUI()
  const { item } = props
  const [picked, setPicked] = useState<string | null>(null)
  const role = picked ?? item.role
  return (
    <>
      <Select
        label={t('labels.roleOf', { name: item.name })}
        hideLabel
        value={role}
        options={rolesFor(props.roles, item.role).map((value) => ({
          value,
          label: roleLabel(t, value),
        }))}
        disabled={props.locked}
        onChange={setPicked}
      />
      {role === item.role ? null : (
        <Button
          type="button"
          busy={props.busy}
          disabled={props.locked}
          onClick={() => void props.onSave(role).then(() => setPicked(null))}
        >
          {t('actions.save')}
        </Button>
      )}
    </>
  )
}

/**
 * Manages an organization's people: change roles, remove members, leave, invite by email
 * and cancel pending invitations. The server checks every permission; these controls only
 * save a round trip.
 */
export function OrganizationMembers(props: OrganizationMembersProps): ReactNode {
  const { client, t, locale, cx } = useAuthUI()
  const { organizationId, currentUserId } = props
  const options = { organizationId, roles: props.roles }
  const members = useFlowInstance(
    () => membersFlow(client, { ...options, currentUserId }),
    options,
    currentUserId,
  )
  const invitations = useFlowInstance(() => invitationsFlow(client, options), options)
  const list = useListState(members)
  const pending = useListState(invitations)
  const roles = props.roles ?? DEFAULT_ROLES
  const locked = list.pending !== null
  const row = (item: MemberItem): ReactNode => (
    <ListItem
      key={item.id}
      title={
        <span className="ag-row">
          <Avatar name={item.name} email={item.email} image={item.image} />
          {item.self ? `${item.name} (${t('labels.you')})` : item.name}
        </span>
      }
      detail={item.email}
    >
      <RolePicker
        item={item}
        roles={roles}
        locked={locked}
        busy={list.pending === item.id}
        onSave={(role) => members.updateRole(item.id, role)}
      />
      {item.self ? (
        <ConfirmButton
          label={t('actions.leave')}
          busy={list.pending === 'self'}
          disabled={locked}
          onConfirm={() => void members.leave().then((done) => done && props.onLeave?.())}
        />
      ) : (
        <ConfirmButton
          label={t('actions.remove')}
          busy={list.pending === item.id}
          disabled={locked}
          onConfirm={() => void members.remove(item.id)}
        />
      )}
    </ListItem>
  )
  return (
    <Card title={t('titles.members')} step="members">
      <Stack>
        <ListStatusLine state={list} />
        <ul className="ag-list">{list.items.map(row)}</ul>
        {props.canInvite === false ? null : (
          <InviteMember {...options} onSent={() => void invitations.load()} />
        )}
        <h3 className={cx('label')}>{t('titles.invitations')}</h3>
        <ListStatusLine state={pending} />
        {pending.status === 'ready' && pending.items.length === 0 ? (
          <p className={cx('hint')}>{t('labels.noInvitations')}</p>
        ) : null}
        <ul className="ag-list">
          {pending.items.map((item) => (
            <ListItem
              key={item.id}
              title={item.email}
              detail={`${roleLabel(t, item.role)} · ${t('labels.expires', {
                date: formatDate(locale.code, item.expiresAt),
              })}`}
            >
              <ConfirmButton
                label={t('actions.cancel')}
                busy={pending.pending === item.id}
                disabled={pending.pending !== null}
                onConfirm={() => void invitations.cancel(item.id)}
              />
            </ListItem>
          ))}
        </ul>
      </Stack>
    </Card>
  )
}
