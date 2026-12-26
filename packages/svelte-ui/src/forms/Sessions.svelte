<!-- @component
Lists the devices signed in to this account. Other devices can be signed out one by one or all at once, each after a second press. Device names come from a fixed list, never from the raw browser text.
-->
<script lang="ts">
import { type SessionItem, sessionsFlow, settingsKey } from '@authward/ui-core'
import Card from '../Card.svelte'
import ConfirmButton from '../ConfirmButton.svelte'
import { useAuthUI } from '../context.js'
import ListItem from '../ListItem.svelte'
import ListStatus from '../ListStatus.svelte'
import { formatDate } from '../list-parts.js'
import { remake, useListState } from '../use-flow.svelte.js'

/**
 * Lists the devices signed in to this account. Other devices can be signed out one by
 * one or all at once, each after a second press. Device names come from a fixed list,
 * never from the raw browser text.
 */
const props: {
  /** The id of this device's session, so it is marked and can't be signed out from the list. */
  currentSessionId?: string | null | undefined
} = $props()
const ui = useAuthUI()
const key = $derived(settingsKey(props.currentSessionId))
const flow = $derived(
  remake(key, () => sessionsFlow(ui().client, { currentSessionId: props.currentSessionId })),
)
const live = useListState(() => flow)
const current = $derived(live.current)
const t = $derived(ui().t)
const others = $derived(current.items.filter((item) => !item.current).length)
function deviceName(item: SessionItem): string {
  const { browser, os } = item.device
  if (browser && os) return t('labels.deviceOn', { browser, os })
  return browser ?? os ?? t('labels.unknownDevice')
}
function detail(item: SessionItem): string {
  if (item.current) return t('labels.thisDevice')
  const date = formatDate(ui().locale.code, item.lastActiveAt ?? item.createdAt)
  return t('labels.lastActive', { date })
}
</script>

<Card title={t('titles.sessions')} step="sessions">
  <div class={ui().cx('form')}>
    <ListStatus state={current} />
    {#if current.items.length > 0}
      <ul class="ag-list">
        {#each current.items as item (item.id)}
          <ListItem title={deviceName(item)} detail={detail(item)}>
            {#if item.current}
              <span class="ag-badge">{t('labels.thisDevice')}</span>
            {:else}
              <ConfirmButton
                label={t('actions.signOutDevice')}
                busy={current.pending === item.id}
                disabled={current.pending !== null}
                onconfirm={() => void flow.revoke(item.id)}
              />
            {/if}
          </ListItem>
        {/each}
      </ul>
    {/if}
    {#if current.status === 'ready' && others === 0}
      <p class={ui().cx('hint')}>{t('labels.noSessions')}</p>
    {/if}
    {#if others > 0}
      <ConfirmButton
        label={t('actions.signOutOthers')}
        busy={current.pending === '*'}
        disabled={current.pending !== null}
        onconfirm={() => void flow.revokeOthers()}
      />
    {/if}
  </div>
</Card>
