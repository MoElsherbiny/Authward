import {
  DEFAULT_ROLES,
  invitationsFlow,
  inviteMemberFlow,
  type MemberItem,
  membersFlow,
} from '@authward/ui-core'
import type { ReactNode } from 'react'
import { Text, View } from 'react-native'
import { useAuthUI } from '../context'
import {
  ConfirmButton,
  formatDate,
  Hint,
  List,
  ListItem,
  ListStatus,
  roleLabel,
} from '../list-parts'
import { Avatar, Choice } from '../org-parts'
import { Button, Card, Field, Messages, useStyles } from '../primitives'
import { RolePicker } from '../role-picker'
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
  const { client, t } = useAuthUI()
  const s = useStyles()
  const { organizationId, roles } = props
  const flow = useFlowInstance(
    () => inviteMemberFlow(client, { organizationId, roles }),
    organizationId,
    roles,
  )
  const state = useFlowState(flow)
  const submit = (): void => void flow.submit().then((done) => done && props.onSent?.())
  return (
    <View style={s.form}>
      <Text role="heading" aria-level={3} style={s.heading}>
        {t('titles.inviteMember')}
      </Text>
      <Messages error={state.error} notice={state.notice} />
      <Field
        label={t('labels.email')}
        kind="email"
        value={state.values.email}
        error={state.fieldErrors.email}
        onChange={(value) => flow.setField('email', value)}
      />
      <Choice
        label={t('labels.role')}
        value={state.values.role}
        options={flow.roles.map((role) => ({ value: role, label: roleLabel(t, role) }))}
        onChange={(value) => flow.setField('role', value)}
      />
      <Button busy={state.status === 'submitting'} onPress={submit}>
        {t('actions.invite')}
      </Button>
    </View>
  )
}

/**
 * Manages an organization's people: change roles, remove members, leave, invite by email
 * and cancel pending invitations. The server checks every permission; these controls only
 * save a round trip.
 */
export function OrganizationMembers(props: OrganizationMembersProps): ReactNode {
  const { client, t, locale } = useAuthUI()
  const s = useStyles()
  const { organizationId, currentUserId, roles } = props
  const members = useFlowInstance(
    () => membersFlow(client, { organizationId, currentUserId, roles }),
    organizationId,
    currentUserId,
    roles,
  )
  const invitations = useFlowInstance(
    () => invitationsFlow(client, { organizationId }),
    organizationId,
  )
  const list = useListState(members)
  const pending = useListState(invitations)
  const locked = list.pending !== null
  const row = (item: MemberItem): ReactNode => (
    <ListItem
      key={item.id}
      title={item.self ? `${item.name} (${t('labels.you')})` : item.name}
      lead={<Avatar name={item.name} email={item.email} image={item.image} />}
      detail={item.email}
    >
      <RolePicker
        item={item}
        roles={roles ?? DEFAULT_ROLES}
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
      <View style={s.form}>
        <ListStatus state={list} />
        <List>{list.items.map(row)}</List>
        {props.canInvite === false ? null : (
          <InviteMember
            organizationId={organizationId}
            roles={roles}
            onSent={() => void invitations.load()}
          />
        )}
        <Text role="heading" aria-level={3} style={s.heading}>
          {t('titles.invitations')}
        </Text>
        <ListStatus state={pending} />
        {pending.status === 'ready' && pending.items.length === 0 ? (
          <Hint>{t('labels.noInvitations')}</Hint>
        ) : null}
        <List>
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
        </List>
      </View>
    </Card>
  )
}
