<script lang="ts">
import { type OneTimeCodeFlow, type OneTimeCodeWording } from '@authward/ui-core'
import Button from '../Button.svelte'
import Card from '../Card.svelte'
import { useAuthUI } from '../context.js'
import Field from '../Field.svelte'
import Form from '../Form.svelte'
import LinkButton from '../LinkButton.svelte'
import Messages from '../Messages.svelte'
import ResendButton from '../ResendButton.svelte'
import { useDone, useFlowState } from '../use-flow.svelte.js'
import TwoFactor from './TwoFactor.svelte'

/** The shared screen behind EmailOtp and PhoneOtp. */
const props: {
  flow: OneTimeCodeFlow
  words: OneTimeCodeWording
  onsignedin?: (() => void) | undefined
  onback?: (() => void) | undefined
} = $props()
const ui = useAuthUI()
const flow = $derived(props.flow)
const words = $derived(props.words)
const live = useFlowState(() => flow)
const current = $derived(live.current)
const t = $derived(ui().t)
const busy = $derived(current.status === 'submitting')
useDone(
  () => current.step,
  () => props.onsignedin?.(),
)
</script>

{#if current.step === 'done'}
  <Card title={t('titles.done')} step="done" />
{:else if current.step === 'two-factor' && current.data}
  <TwoFactor
    challenge={current.data}
    onsignedin={props.onsignedin}
    oncancel={() => flow.changeAddress()}
  />
{:else if current.step === 'code'}
  <Card title={t(words.title)} subtitle={t(words.hint)} step="code">
    <Form onsubmit={() => void flow.verify()}>
      <Messages error={current.error} notice={current.notice} />
      <Field
        label={t('labels.code')}
        value={current.values.code}
        onchange={(value) => flow.setField('code', value)}
        error={current.fieldErrors.code}
        autocomplete="one-time-code"
        inputmode="numeric"
        maxlength={40}
        code
        autofocus
      />
      <Button {busy}>{t('actions.verify')}</Button>
      <ResendButton resendIn={current.resendIn} {busy} onsend={() => void flow.sendCode()} />
      <LinkButton label={t(words.change)} onclick={() => flow.changeAddress()} />
    </Form>
  </Card>
{:else}
  <Card title={t(words.title)} step="address">
    <Form onsubmit={() => void flow.sendCode()}>
      <Messages error={current.error} notice={null} />
      <Field
        label={t(words.label)}
        type={words.type}
        name={words.name}
        autocomplete={words.type}
        inputmode={words.type}
        value={current.values.address}
        onchange={(value) => flow.setField('address', value)}
        error={current.fieldErrors.address}
      />
      <Button {busy}>{t('actions.sendCode')}</Button>
      {#if props.onback}
        <LinkButton label={t('actions.otherOptions')} onclick={props.onback} />
      {/if}
    </Form>
  </Card>
{/if}
