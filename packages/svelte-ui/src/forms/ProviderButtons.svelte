<script lang="ts">
import { providerIcon, type SignInOptionsFlow } from '@authward/ui-core'
import Button from '../Button.svelte'
import { useAuthUI } from '../context.js'
import Messages from '../Messages.svelte'
import { useFlowState } from '../use-flow.svelte.js'

/** The one-press ways to sign in: social providers, then a passkey. */
const props: {
  flow: SignInOptionsFlow
  /** Offer the passkey button, which only signs in people who have one. */
  offerPasskey: boolean
} = $props()
const ui = useAuthUI()
const flow = $derived(props.flow)
const live = useFlowState(() => flow)
const current = $derived(live.current)
const t = $derived(ui().t)
const busy = $derived(current.status === 'submitting')
// Pictures with an address that isn't safe to load are left out here.
const providers = $derived(
  ui().features.providers.map((provider) => ({ ...provider, icon: providerIcon(provider) })),
)
async function go(id: string): Promise<void> {
  const url = await flow.social(id)
  if (url) ui().navigate(url)
}
</script>

<!-- One Tap has no button of its own, but its error shows here too. -->
{#if providers.length > 0 || props.offerPasskey || current.error}
  <div class="ag-providers">
    <Messages error={current.error} notice={null} />
    {#each providers as provider (provider.id)}
      <Button
        type="button"
        variant="secondary"
        busy={busy && current.values.pending === provider.id}
        disabled={busy}
        onclick={() => void go(provider.id)}
      >{#if provider.icon}<img class="ag-icon" src={provider.icon} alt="" />{/if}{t('actions.continueWith', { provider: provider.label })}</Button>
    {/each}
    {#if props.offerPasskey}
      <Button
        type="button"
        variant="secondary"
        busy={busy && current.values.pending === 'passkey'}
        disabled={busy}
        onclick={() => void flow.passkey()}
      >
        {t('actions.usePasskey')}
      </Button>
    {/if}
  </div>
{/if}
