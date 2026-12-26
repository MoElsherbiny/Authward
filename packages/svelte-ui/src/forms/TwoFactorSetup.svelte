<!-- @component
Turns two-step verification on and off and makes new backup codes. Every change asks for the password first, or for a second factor from people without one. The setup key and backup codes live only in memory and are dropped as soon as the person leaves the step.
-->
<script lang="ts">
import { type SetupMethod, settingsKey, twoFactorSetupFlow } from '@authward/ui-core'
import type { Snippet } from 'svelte'
import Button from '../Button.svelte'
import Card from '../Card.svelte'
import CopyButton from '../CopyButton.svelte'
import { useAuthUI } from '../context.js'
import Field from '../Field.svelte'
import Form from '../Form.svelte'
import Messages from '../Messages.svelte'
import PasswordField from '../PasswordField.svelte'
import { remake, useFlowState } from '../use-flow.svelte.js'

/**
 * Turns two-step verification on and off and makes new backup codes. Every change asks
 * for the password first, or for a second factor from people without one. The setup key and backup codes live only in memory and are
 * dropped as soon as the person leaves the step.
 */
const props: {
  /** Whether two-step verification is already on for this user. */
  enabled: boolean
  /** Ask for the password first. Default: unless the server said the user has none. */
  requirePassword?: boolean | undefined
  /** The method to turn on. Default: an authenticator app (`totp`). */
  method?: SetupMethod | undefined
  /**
   * Draws the QR code for the `otpauth://` link with the library of your choice.
   * Without it, people type the setup key shown under the heading.
   */
  qr?: Snippet<[string]> | undefined
} = $props()
const ui = useAuthUI()
const requirePassword = $derived(props.requirePassword ?? ui().features.hasPassword !== false)
const key = $derived(settingsKey(props.enabled, requirePassword))
const flow = $derived(
  remake(key, () => twoFactorSetupFlow(ui().client, { enabled: props.enabled, requirePassword })),
)
const live = useFlowState(() => flow)
const current = $derived(live.current)
const t = $derived(ui().t)
const busy = $derived(current.status === 'submitting')
const codes = $derived(current.data?.backupCodes ?? [])
const uri = $derived(current.data?.totpURI)
const secret = $derived(current.data?.secret)
const digits = $derived(current.data?.digits ?? 6)
const on = $derived(current.step === 'on')
const asksPassword = $derived(
  current.step === 'enable' || current.step === 'disable' || current.step === 'regenerate',
)
</script>

{#snippet cancel()}
  <Button type="button" variant="secondary" onclick={() => flow.cancel()}>{t('actions.cancel')}</Button>
{/snippet}

{#if current.step === 'backup'}
  <Card title={t('titles.backupCodes')} subtitle={t('hints.backupCodes')} step="backup">
    <div class={ui().cx('form')}>
      <ul class="ag-codes" aria-label={t('titles.backupCodes')}>
        {#each codes as value (value)}<li>{value}</li>{/each}
      </ul>
      <CopyButton text={codes.join('\n')} />
      <Button type="button" onclick={() => flow.finish()}>{t('actions.done')}</Button>
    </div>
  </Card>
{:else if current.step === 'scan'}
  <Card title={t('titles.scan')} subtitle={t('hints.scan', { digits })} step="scan">
    <Form onsubmit={() => void flow.confirm()}>
      <Messages error={current.error} notice={null} />
      {#if uri && props.qr}{@render props.qr(uri)}{/if}
      {#if secret}
        <p class={ui().cx('hint')}>{`${t('labels.manualKey')}: `}<span class="ag-secret">{secret}</span></p>
      {/if}
      <Field
        label={t('labels.code')}
        name="code"
        autocomplete="one-time-code"
        inputmode="numeric"
        code
        maxlength={digits}
        autofocus
        value={current.values.code}
        onchange={(value) => flow.setField('code', value)}
        error={current.fieldErrors.code}
      />
      <Button {busy}>{t('actions.verify')}</Button>
      {@render cancel()}
    </Form>
  </Card>
{:else if asksPassword}
  <Card title={t('titles.twoFactorSetup')} subtitle={t('hints.confirmPassword')} step={current.step}>
    <Form onsubmit={() => void flow.submitPassword()}>
      <Messages error={current.error} notice={null} />
      <PasswordField
        label={t('labels.password')}
        name="password"
        autocomplete="current-password"
        autofocus
        value={current.values.password}
        onchange={(value) => flow.setField('password', value)}
        error={current.fieldErrors.password}
      />
      <Button {busy}>{t('actions.continue')}</Button>
      {@render cancel()}
    </Form>
  </Card>
{:else}
  <Card title={t('titles.twoFactorSetup')} step={current.step}>
    <div class={ui().cx('form')}>
      <Messages error={current.error} notice={current.notice} />
      <p class="ag-row">
        <span class={ui().cx('label')}>{t('titles.twoFactorSetup')}</span>
        <span class="ag-badge">{t(on ? 'labels.twoFactorOn' : 'labels.twoFactorOff')}</span>
      </p>
      {#if on}
        <Button type="button" variant="secondary" {busy} onclick={() => flow.start('regenerate')}>{t('actions.regenerateCodes')}</Button>
        <Button type="button" variant="danger" disabled={busy} onclick={() => flow.start('disable')}>{t('actions.disableTwoFactor')}</Button>
      {:else}
        <Button type="button" {busy} onclick={() => flow.start('enable', props.method)}>{t('actions.enableTwoFactor')}</Button>
      {/if}
    </div>
  </Card>
{/if}
