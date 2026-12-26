<!-- @component
The consent page of the OpenID provider: which app asks, for what, and where the answer goes. It warns about apps nobody checked and about programs on the user's own device.
-->
<script lang="ts">
import { consentFlow, scopeText, settingsKey } from '@authward/ui-core'
import Button from '../Button.svelte'
import Card from '../Card.svelte'
import { useAuthUI } from '../context.js'
import Details from '../Details.svelte'
import Messages from '../Messages.svelte'
import RequestSteps from '../RequestSteps.svelte'
import Stack from '../Stack.svelte'
import { remake, useFlowState, useLoad } from '../use-flow.svelte.js'

/**
 * The consent page of the OpenID provider: which app asks, for what, and where the answer
 * goes. It warns about apps nobody checked and about programs on the user's own device.
 */
const props: {
  /** The value of `?consent_request=` on your consent page. */
  consentRequest: string | null | undefined
} = $props()
const ui = useAuthUI()
const key = $derived(settingsKey(props.consentRequest))
const flow = $derived(
  remake(key, () => consentFlow(ui().client, { consentRequest: props.consentRequest })),
)
const live = useFlowState(() => flow)
const current = $derived(live.current)
const t = $derived(ui().t)
const cx = $derived(ui().cx)
const data = $derived(current.data)
const busy = $derived(current.status === 'submitting')
const title = $derived(data ? t('titles.consent', { app: data.clientName }) : t('labels.loading'))
useLoad(() => flow)
async function answer(send: () => Promise<string | null>): Promise<void> {
  const url = await send()
  if (url) ui().navigate(url)
}
</script>

<RequestSteps
  state={current}
  {title}
  done={t('titles.redirecting')}
  onretry={() => void flow.load()}
>
  {#if data}
    <Card {title} step="ready">
      <Stack>
        <Messages error={current.error} notice={null} />
        {#if !data.verified}<p class={cx('hint')}>{t('hints.consentUnverified')}</p>{/if}
        {#if data.onDevice}<p class={cx('hint')}>{t('hints.consentOnDevice')}</p>{/if}
        {#if data.scopes.length > 0}
          <p class={cx('label')}>{t('hints.consentScopes')}</p>
          <ul class="ag-scopes">
            {#each data.scopes as scope (scope)}<li>{scopeText(t, scope)}</li>{/each}
          </ul>
        {/if}
        <Details
          rows={[
            [t('labels.vouchedBy'), data.clientHost],
            [t('labels.resource'), data.resource],
            [t('labels.goesTo'), data.redirectOrigin],
          ]}
        />
        <Button type="button" {busy} onclick={() => void answer(flow.accept)}>
          {t('actions.allow')}
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onclick={() => void answer(flow.deny)}
        >
          {t('actions.deny')}
        </Button>
      </Stack>
    </Card>
  {/if}
</RequestSteps>
