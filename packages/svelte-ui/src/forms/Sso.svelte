<!-- @component
Single sign-on: takes people to their company's sign-in page from their work email.
-->
<script lang="ts">
import { settingsKey, ssoFlow } from '@authward/ui-core'
import Button from '../Button.svelte'
import Card from '../Card.svelte'
import { useAuthUI } from '../context.js'
import Field from '../Field.svelte'
import Form from '../Form.svelte'
import LinkButton from '../LinkButton.svelte'
import Messages from '../Messages.svelte'
import { remake, useFlowState } from '../use-flow.svelte.js'

/** Single sign-on: takes people to their company's sign-in page from their work email. */
const props: {
  /** Fills in the email field, such as the address a sign-in just used. */
  email?: string | null | undefined
  /** Shows a way back to the other ways to sign in. */
  onback?: (() => void) | undefined
} = $props()
const ui = useAuthUI()
const connections = $derived(ui().features.sso)
const key = $derived(settingsKey(props.email, ui().callbackURL, ui().errorCallbackURL, connections))
const flow = $derived(
  remake(key, () => {
    const { client, callbackURL, errorCallbackURL } = ui()
    const { email } = props
    return ssoFlow(client, { callbackURL, errorCallbackURL, connections, email })
  }),
)
const live = useFlowState(() => flow)
const current = $derived(live.current)
const t = $derived(ui().t)
async function submit(): Promise<void> {
  const url = await flow.submit()
  if (url) ui().navigate(url)
}
</script>

{#if current.step === 'leaving'}
  <Card title={t('titles.redirecting')} step="leaving" />
{:else}
  <Card title={t('titles.sso')} subtitle={t('hints.sso')} step="form">
    <Form onsubmit={() => void submit()}>
      <Messages error={current.error} notice={null} />
      <Field
        label={t('labels.workEmail')}
        type="email"
        name="email"
        autocomplete="email"
        inputmode="email"
        value={current.values.email}
        onchange={(value) => flow.setField('email', value)}
        error={current.fieldErrors.email}
      />
      <Button busy={current.status === 'submitting'}>{t('actions.continue')}</Button>
      {#if props.onback}
        <LinkButton label={t('actions.otherOptions')} onclick={props.onback} />
      {/if}
    </Form>
  </Card>
{/if}
