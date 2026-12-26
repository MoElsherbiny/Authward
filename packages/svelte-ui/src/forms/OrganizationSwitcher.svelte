<!-- @component
Lists the user's organizations and opens one. The server checks membership on every switch.
-->
<script lang="ts">
import { organizationsFlow, settingsKey } from '@authward/ui-core'
import Avatar from '../Avatar.svelte'
import Button from '../Button.svelte'
import Card from '../Card.svelte'
import { useAuthUI } from '../context.js'
import ListItem from '../ListItem.svelte'
import ListStatus from '../ListStatus.svelte'
import { remake, useListState } from '../use-flow.svelte.js'

/** Lists the user's organizations and opens one. The server checks membership on every switch. */
const props: {
  /** The session's open organization, or `null` for the personal account. */
  activeOrganizationId?: string | null | undefined
  /** Show "Personal account" as a choice. On by default. */
  allowPersonal?: boolean | undefined
  /** Runs after a switch, such as a router refresh. */
  onswitch?: ((organizationId: string | null) => void) | undefined
} = $props()
const ui = useAuthUI()
const key = $derived(settingsKey(props.activeOrganizationId))
const flow = $derived(
  remake(key, () => {
    const { activeOrganizationId } = props
    return organizationsFlow(ui().client, { activeOrganizationId })
  }),
)
const live = useListState(() => flow)
const current = $derived(live.current)
const t = $derived(ui().t)
const locked = $derived(current.pending !== null)
// Read again on each new state, which is when a switch has finished.
const personalActive = $derived(current && flow.activeId() === null)
function open(id: string | null): void {
  void flow.setActive(id).then((done) => done && props.onswitch?.(id))
}
</script>

{#snippet badge()}<span class="ag-badge">{t('labels.current')}</span>{/snippet}
{#snippet openButton(id: string | null, pendingKey: string, active: boolean)}
  <Button
    type="button"
    variant="secondary"
    busy={current.pending === pendingKey}
    disabled={locked || active}
    onclick={() => open(id)}
  >{t('actions.open')}</Button>
{/snippet}

<Card title={t('titles.organizations')} step="organizations">
  <div class={ui().cx('form')}>
    <ListStatus state={current} />
    <ul class="ag-list">
      {#if props.allowPersonal !== false}
        <ListItem title={t('labels.personalAccount')} badge={personalActive ? badge : undefined}>
          {@render openButton(null, '-', personalActive)}
        </ListItem>
      {/if}
      {#each current.items as item (item.id)}
        <ListItem detail={item.slug} badge={item.active ? badge : undefined}>
          {#snippet lead()}<span class="ag-row"><Avatar name={item.name} image={item.logo} />{item.name}</span>{/snippet}
          {@render openButton(item.id, item.id, item.active)}
        </ListItem>
      {/each}
    </ul>
  </div>
</Card>
