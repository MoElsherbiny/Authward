<!-- @component
Manages an organization's people: change roles, remove members, leave, invite by email and cancel pending invitations. The server checks every permission; these controls only save a round trip.
-->
<script lang="ts">
import { DEFAULT_ROLES, invitationsFlow, membersFlow, settingsKey } from '@authward/ui-core'
import Avatar from '../Avatar.svelte'
import Card from '../Card.svelte'
import ConfirmButton from '../ConfirmButton.svelte'
import { useAuthUI } from '../context.js'
import ListItem from '../ListItem.svelte'
import ListStatus from '../ListStatus.svelte'
import { formatDate, roleLabel } from '../list-parts.js'
import RolePicker from '../RolePicker.svelte'
import { remake, useListState } from '../use-flow.svelte.js'
import InviteMember from './InviteMember.svelte'

/**
 * Manages an organization's people: change roles, remove members, leave, invite by email
 * and cancel pending invitations. The server checks every permission; these controls only
 * save a round trip.
 */
const props: {
  /** The organization to manage. Defaults to the session's open one. */
  organizationId?: string | undefined
  /** The signed-in user's id, so their own row offers "Leave" instead of "Remove". */
  currentUserId?: string | null | undefined
  /** The roles to offer. Defaults to member, admin and owner. */
  roles?: readonly string[] | undefined
  /** Hide the invite form, such as for people who can't invite. */
  canInvite?: boolean | undefined
  /** Runs after the user leaves the organization. */
  onleave?: (() => void) | undefined
} = $props()
const ui = useAuthUI()
const key = $derived(settingsKey(props.organizationId, props.currentUserId, props.roles))
const members = $derived(
  remake(key, () => {
    const { organizationId, currentUserId, roles } = props
    return membersFlow(ui().client, { organizationId, currentUserId, roles })
  }),
)
const invitations = $derived(
  remake(key, () => {
    const { organizationId, roles } = props
    return invitationsFlow(ui().client, { organizationId, roles })
  }),
)
const peopleLive = useListState(() => members)
const sentLive = useListState(() => invitations)
const people = $derived(peopleLive.current)
const sent = $derived(sentLive.current)
const t = $derived(ui().t)
const locked = $derived(people.pending !== null)
const roles = $derived(props.roles ?? DEFAULT_ROLES)
function expires(date: Date | null): string {
  return t('labels.expires', { date: formatDate(ui().locale.code, date) })
}
</script>

<Card title={t('titles.members')} step="members">
  <div class={ui().cx('form')}>
    <ListStatus state={people} />
    <ul class="ag-list">
      {#each people.items as item (item.id)}
        <ListItem detail={item.email}>
          {#snippet lead()}<span class="ag-row"><Avatar name={item.name} email={item.email} image={item.image} />{item.self ? `${item.name} (${t('labels.you')})` : item.name}</span>{/snippet}
          <RolePicker
            {item}
            {roles}
            {locked}
            busy={people.pending === item.id}
            onsave={(role) => members.updateRole(item.id, role)}
          />
          {#if item.self}
            <ConfirmButton
              label={t('actions.leave')}
              busy={people.pending === 'self'}
              disabled={locked}
              onconfirm={() => void members.leave().then((done) => done && props.onleave?.())}
            />
          {:else}
            <ConfirmButton
              label={t('actions.remove')}
              busy={people.pending === item.id}
              disabled={locked}
              onconfirm={() => void members.remove(item.id)}
            />
          {/if}
        </ListItem>
      {/each}
    </ul>
    {#if props.canInvite !== false}
      <InviteMember
        organizationId={props.organizationId}
        roles={props.roles}
        onsent={() => void invitations.load()}
      />
    {/if}
    <h3 class={ui().cx('label')}>{t('titles.invitations')}</h3>
    <ListStatus state={sent} />
    {#if sent.status === 'ready' && sent.items.length === 0}
      <p class={ui().cx('hint')}>{t('labels.noInvitations')}</p>
    {/if}
    <ul class="ag-list">
      {#each sent.items as item (item.id)}
        <ListItem title={item.email} detail={`${roleLabel(t, item.role)} · ${expires(item.expiresAt)}`}>
          <ConfirmButton
            label={t('actions.cancel')}
            busy={sent.pending === item.id}
            disabled={sent.pending !== null}
            onconfirm={() => void invitations.cancel(item.id)}
          />
        </ListItem>
      {/each}
    </ul>
  </div>
</Card>
