<!-- @component
Asks for the second factor again before a sensitive change. `AuthUIProvider` shows it by itself when the server wants a confirmation, so place it only on a page of your own.
-->
<script lang="ts">
import { stepUpFlow } from '@authward/ui-core'
import Button from '../Button.svelte'
import Card from '../Card.svelte'
import { useAuthUI } from '../context.js'
import Field from '../Field.svelte'
import Form from '../Form.svelte'
import Messages from '../Messages.svelte'
import ResendButton from '../ResendButton.svelte'
import { useDone, useFlowState } from '../use-flow.svelte.js'

/**
 * Asks for the second factor again before a sensitive change. `AuthUIProvider` shows it by
 * itself when the server wants a confirmation, so place it only on a page of your own.
 */
const props: {
  /** Runs once the person confirmed it's them. */
  onconfirmed: () => void
  oncancel: () => void
} = $props()
const ui = useAuthUI()
const flow = stepUpFlow(ui().client, { passkey: ui().passkey.signIn })
const live = useFlowState(flow)
const current = $derived(live.current)
const t = $derived(ui().t)
const busy = $derived(current.status === 'submitting')
useDone(
  () => current.step,
  () => props.onconfirmed(),
)
</script>

<Card title={t('titles.stepUp')} subtitle={t('hints.stepUp')} step="step-up">
  <Form onsubmit={() => void flow.submit()}>
    <Messages error={current.error} notice={current.notice} />
    <Field
      label={t('labels.code')}
      value={current.values.code}
      onchange={(value) => flow.setField('code', value)}
      error={current.fieldErrors.code}
      autocomplete="one-time-code"
      inputmode="text"
      maxlength={40}
      code
      autofocus
    />
    <Button {busy}>{t('actions.confirm')}</Button>
    <ResendButton
      label={t('actions.sendEmailCode')}
      resendIn={current.resendIn}
      {busy}
      onsend={() => void flow.sendCode('email-otp')}
    />
    {#if ui().features.phoneCode}
      <ResendButton
        label={t('actions.sendTextCode')}
        resendIn={current.resendIn}
        {busy}
        onsend={() => void flow.sendCode('sms')}
      />
    {/if}
    {#if ui().features.passkey && ui().passkey.signIn}
      <Button type="button" variant="secondary" disabled={busy} onclick={() => void flow.passkey()}>
        {t('actions.usePasskey')}
      </Button>
    {/if}
    <Button type="button" variant="secondary" onclick={props.oncancel}>
      {t('actions.cancel')}
    </Button>
  </Form>
</Card>
