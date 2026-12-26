<!-- @component
Lists the ways to sign in: password and connected providers. The last one can't be removed, so nobody locks themselves out.
-->
<script lang="ts">
import { linkedAccountsFlow, type ProviderOption, settingsKey } from '@authward/ui-core'
import Button from '../Button.svelte'
import Card from '../Card.svelte'
import ConfirmButton from '../ConfirmButton.svelte'
import { useAuthUI } from '../context.js'
import ListItem from '../ListItem.svelte'
import ListStatus from '../ListStatus.svelte'
import { remake, useListState } from '../use-flow.svelte.js'

/**
 * Lists the ways to sign in: password and connected providers. The last one can't be
 * removed, so nobody locks themselves out.
 */
const props: {
  /** Providers people can connect, such as `{ id: 'github', label: 'GitHub' }`. */
  providers?: readonly ProviderOption[] | undefined
  /** Where the provider sends people back. Default: the provider's `callbackURL`. */
  callbackURL?: string | undefined
  /** Opens the provider's page. Default: the provider's `navigate`. Only `https` addresses arrive here. */
  navigate?: ((url: string) => void) | undefined
} = $props()
const ui = useAuthUI()
const back = $derived(props.callbackURL ?? ui().callbackURL)
const key = $derived(settingsKey(back))
const flow = $derived(remake(key, () => linkedAccountsFlow(ui().client, { callbackURL: back })))
const live = useListState(() => flow)
const current = $derived(live.current)
const t = $derived(ui().t)
const providers = $derived(props.providers ?? ui().features.providers)
const linked = $derived(new Set(current.items.map((item) => item.providerId)))
function label(id: string): string {
  if (id === 'credential') return t('labels.passwordMethod')
  return providers.find((item) => item.id === id)?.label ?? id
}
async function connect(id: string): Promise<void> {
  const url = await flow.link(id)
  if (url) (props.navigate ?? ui().navigate)(url)
}
</script>

<Card title={t('titles.linkedAccounts')} step="accounts">
  <div class={ui().cx('form')}>
    <ListStatus state={current} />
    {#if current.items.length > 0}
      <ul class="ag-list">
        {#each current.items as item (item.id)}
          <ListItem title={label(item.providerId)}>
            <ConfirmButton
              label={t('actions.unlink')}
              busy={current.pending === item.id}
              disabled={current.pending !== null}
              onconfirm={() => void flow.unlink(item)}
            />
          </ListItem>
        {/each}
      </ul>
    {/if}
    {#each providers.filter((item) => !linked.has(item.id)) as item (item.id)}
      <Button
        type="button"
        variant="secondary"
        busy={current.pending === item.id}
        disabled={current.pending !== null}
        onclick={() => void connect(item.id)}
      >{t('actions.link', { provider: item.label })}</Button>
    {/each}
  </div>
</Card>
