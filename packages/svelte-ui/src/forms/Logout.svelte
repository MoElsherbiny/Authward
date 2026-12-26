<!-- @component
Asks before it signs someone out for another app, since any site can link here.
-->
<script lang="ts">
import { logoutFlow, settingsKey } from '@authward/ui-core'
import Button from '../Button.svelte'
import Card from '../Card.svelte'
import { useAuthUI } from '../context.js'
import Messages from '../Messages.svelte'
import NavLink from '../NavLink.svelte'
import RequestSteps from '../RequestSteps.svelte'
import Stack from '../Stack.svelte'
import { remake, useFlowState, useLoad } from '../use-flow.svelte.js'

/** Asks before it signs someone out for another app, since any site can link here. */
const props: {
  /** The value of `?logout_request=` on your sign-out page. */
  logoutRequest: string | null | undefined
  /** Where "Stay signed in" goes. */
  homeURL?: string | undefined
} = $props()
const ui = useAuthUI()
const key = $derived(settingsKey(props.logoutRequest))
const flow = $derived(
  remake(key, () => logoutFlow(ui().client, { logoutRequest: props.logoutRequest })),
)
const live = useFlowState(() => flow)
const current = $derived(live.current)
const t = $derived(ui().t)
const app = $derived(current.data?.clientName)
const title = $derived(app ? t('titles.logoutFrom', { app }) : t('titles.logout'))
useLoad(() => flow)
async function confirm(): Promise<void> {
  const url = await flow.confirm()
  if (url) ui().navigate(url)
}
</script>

<RequestSteps
  state={current}
  {title}
  done={t('titles.signedOut')}
  onretry={() => void flow.load()}
>
  <Card {title} subtitle={t('hints.logout')} step="ready">
    <Stack>
      <Messages error={current.error} notice={null} />
      <Button
        type="button"
        busy={current.status === 'submitting'}
        onclick={() => void confirm()}
      >
        {t('actions.signOut')}
      </Button>
      <NavLink href={props.homeURL} label={t('actions.stay')} />
    </Stack>
  </Card>
</RequestSteps>
