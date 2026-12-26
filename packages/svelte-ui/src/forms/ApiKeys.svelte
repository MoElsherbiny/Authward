<!-- @component
Lists the user's API keys by name and first characters, and creates, turns off, rotates and deletes them. A full secret appears once, right after it is made, and is never kept.
-->
<script lang="ts">
import { type ApiKeyItem, apiKeysFlow, createApiKeyFlow } from '@authward/ui-core'
import Button from '../Button.svelte'
import Card from '../Card.svelte'
import ConfirmButton from '../ConfirmButton.svelte'
import { useAuthUI } from '../context.js'
import ListItem from '../ListItem.svelte'
import ListStatus from '../ListStatus.svelte'
import { formatDate } from '../list-parts.js'
import { useListState } from '../use-flow.svelte.js'
import ApiKeySecret from './ApiKeySecret.svelte'
import CreateApiKey from './CreateApiKey.svelte'

/**
 * Lists the user's API keys by name and first characters, and creates, turns off, rotates
 * and deletes them. A full secret appears once, right after it is made, and is never kept.
 */
const ui = useAuthUI()
const flow = apiKeysFlow(ui().client)
const create = createApiKeyFlow(ui().client)
const live = useListState(flow)
const current = $derived(live.current)
const t = $derived(ui().t)
const locked = $derived(current.pending !== null)
let rotated: string | null = $state(null)
function detail(item: ApiKeyItem): string {
  const locale = ui().locale.code
  return [
    `${item.start}…`,
    item.enabled ? '' : t('labels.keyOff'),
    item.expiresAt
      ? t('labels.expires', { date: formatDate(locale, item.expiresAt) })
      : t('labels.never'),
    item.lastUsedAt
      ? t('labels.lastUsed', { date: formatDate(locale, item.lastUsedAt) })
      : t('labels.neverUsed'),
  ]
    .filter(Boolean)
    .join(' · ')
}
</script>

<Card title={t('titles.apiKeys')} step="api-keys">
  <div class={ui().cx('form')}>
    <ListStatus state={current} />
    {#if rotated}
      <ApiKeySecret
        secret={rotated}
        ondone={() => {
          rotated = null
        }}
      />
    {/if}
    {#if current.status === 'ready' && current.items.length === 0}
      <p class={ui().cx('hint')}>{t('labels.noKeys')}</p>
    {/if}
    <ul class="ag-list">
      {#each current.items as item (item.id)}
        <ListItem title={item.name} detail={detail(item)}>
          <Button
            type="button"
            variant="secondary"
            busy={current.pending === item.id}
            disabled={locked}
            onclick={() => void flow.setEnabled(item.id, !item.enabled)}
          >{t(item.enabled ? 'actions.turnOff' : 'actions.turnOn')}</Button>
          <ConfirmButton
            label={t('actions.rotate')}
            disabled={locked}
            onconfirm={() =>
              void flow.rotate(item.id).then((secret) => {
                rotated = secret
              })}
          />
          <ConfirmButton
            label={t('actions.delete')}
            disabled={locked}
            onconfirm={() => void flow.remove(item.id)}
          />
        </ListItem>
      {/each}
    </ul>
    <CreateApiKey flow={create} oncreated={() => void flow.load()} />
  </div>
</Card>
