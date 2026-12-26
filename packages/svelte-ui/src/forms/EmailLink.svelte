<script lang="ts">
import { type EmailLinkFlow } from '@authward/ui-core'
import Button from '../Button.svelte'
import Card from '../Card.svelte'
import { useAuthUI } from '../context.js'
import Field from '../Field.svelte'
import Form from '../Form.svelte'
import LinkButton from '../LinkButton.svelte'
import Messages from '../Messages.svelte'
import ResendButton from '../ResendButton.svelte'
import { useFlowState } from '../use-flow.svelte.js'

/** The shared screen behind MagicLink and VerifyEmail. */
const props: { flow: EmailLinkFlow; title: string; onback?: (() => void) | undefined } = $props()
const ui = useAuthUI()
const flow = $derived(props.flow)
const live = useFlowState(() => flow)
const current = $derived(live.current)
const t = $derived(ui().t)
const sent = $derived(current.step === 'sent')
const busy = $derived(current.status === 'submitting')
</script>

<Card title={sent ? t('titles.checkEmail') : props.title} step={current.step}>
  <Form onsubmit={() => void flow.submit()}>
    <Messages error={current.error} notice={current.notice} />
    <Field
      label={t('labels.email')}
      type="email"
      name="email"
      autocomplete="email"
      inputmode="email"
      value={current.values.email}
      onchange={(value) => flow.setField('email', value)}
      error={current.fieldErrors.email}
    />
    {#if sent}
      <ResendButton resendIn={current.resendIn} {busy} onsend={() => void flow.submit()} />
    {:else}
      <Button {busy}>{t('actions.sendLink')}</Button>
    {/if}
    {#if props.onback}
      <LinkButton label={t('actions.otherOptions')} onclick={props.onback} />
    {/if}
  </Form>
</Card>
