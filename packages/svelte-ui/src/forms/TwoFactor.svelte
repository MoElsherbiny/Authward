<!-- @component
The second step of a sign-in: an app code, a sent code, a passkey or a backup code.
-->
<script lang="ts">
import { settingsKey, type TwoFactorData, twoFactorFlow, twoFactorView } from '@authward/ui-core'
import Button from '../Button.svelte'
import Card from '../Card.svelte'
import { useAuthUI } from '../context.js'
import Field from '../Field.svelte'
import Form from '../Form.svelte'
import LinkButton from '../LinkButton.svelte'
import Messages from '../Messages.svelte'
import NavLink from '../NavLink.svelte'
import ResendButton from '../ResendButton.svelte'
import { remake, useDone, useFlowState } from '../use-flow.svelte.js'

/** The second step of a sign-in: an app code, a sent code, a passkey or a backup code. */
const props: {
  /** The step to finish: a sign-in flow's `data`, or `route.challenge` after a redirect. */
  challenge: TwoFactorData
  /** Runs once the user is signed in, such as to navigate away. */
  onsignedin?: (() => void) | undefined
  /** Goes back to the first step. Without it, a link to the sign-in page shows. */
  oncancel?: (() => void) | undefined
  /** Offer "trust this device". Default: when the server can remember devices. */
  offerTrustDevice?: boolean | undefined
} = $props()
const ui = useAuthUI()
const key = $derived(settingsKey(props.challenge))
const flow = $derived(
  remake(key, () => {
    const { client, passkey } = ui()
    return twoFactorFlow(client, { challenge: props.challenge, passkey: passkey.signIn })
  }),
)
const live = useFlowState(() => flow)
const current = $derived(live.current)
const t = $derived(ui().t)
const busy = $derived(current.status === 'submitting')
const view = $derived(
  twoFactorView(current.data ?? props.challenge, {
    canUsePasskey: ui().passkey.signIn !== undefined,
    trustDeviceDays: ui().features.trustDeviceDays,
    offerTrustDevice: props.offerTrustDevice,
  }),
)
const method = $derived(view.method)
let trust = $state(false)
useDone(
  () => current.step,
  () => props.onsignedin?.(),
)
</script>

{#if current.step === 'done'}
  <Card title={t('titles.done')} step="done" />
{:else}
  <Card title={t('titles.twoFactor')} subtitle={t(`hints.${method}`)} step="two-factor">
    <Form onsubmit={() => void (view.passkeyOnly ? flow.passkey() : flow.submit(trust))}>
      <Messages error={current.error} notice={current.notice} />
      {#if !view.passkeyOnly}
        {#key method}
          <Field
            label={t(`methods.${method}`)}
            value={current.values.code}
            onchange={(value) => flow.setField('code', value)}
            error={current.fieldErrors.code}
            autocomplete="one-time-code"
            inputmode={method === 'backup-code' ? 'text' : 'numeric'}
            maxlength={40}
            code
            autofocus
          />
        {/key}
      {/if}
      {#if view.trustDays > 0}
        <label class="ag-check"><input type="checkbox" bind:checked={trust} />{t('labels.trustDevice', { count: view.trustDays })}</label>
      {/if}
      <Button {busy}>{t(view.passkeyOnly ? 'actions.usePasskey' : 'actions.verify')}</Button>
      {#if view.sends}
        <ResendButton resendIn={current.resendIn} {busy} onsend={() => void flow.sendCode()} />
      {/if}
      {#each view.others as other (other)}
        <LinkButton label={t(`methods.${other}`)} onclick={() => flow.switchMethod(other)} />
      {/each}
      {#if props.oncancel}
        <LinkButton label={t('actions.back')} onclick={props.oncancel} />
      {:else}
        <NavLink href={ui().links.signIn} label={t('actions.back')} />
      {/if}
    </Form>
  </Card>
{/if}
