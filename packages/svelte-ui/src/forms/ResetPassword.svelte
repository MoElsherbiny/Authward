<!-- @component
Sets a new password from a reset link.
-->
<script lang="ts">
import { resetPasswordFlow, settingsKey } from '@authward/ui-core'
import Button from '../Button.svelte'
import Card from '../Card.svelte'
import { useAuthUI } from '../context.js'
import Form from '../Form.svelte'
import Messages from '../Messages.svelte'
import NavLink from '../NavLink.svelte'
import PasswordField from '../PasswordField.svelte'
import StrengthMeter from '../StrengthMeter.svelte'
import { remake, useFlowState } from '../use-flow.svelte.js'

/** Sets a new password from a reset link. */
const props: {
  /** The token from the reset link, usually read from `?token=`. */
  token: string | null | undefined
} = $props()
const ui = useAuthUI()
const minPasswordLength = $derived(ui().minPasswordLength)
const key = $derived(settingsKey(props.token, minPasswordLength))
const flow = $derived(
  remake(key, () => resetPasswordFlow(ui().client, { token: props.token, minPasswordLength })),
)
const live = useFlowState(() => flow)
const current = $derived(live.current)
const t = $derived(ui().t)
const links = $derived(ui().links)
// Reading the password makes the meter update as the user types.
const strength = $derived.by(() => {
  void current.values.password
  return flow.strength()
})
</script>

{#if current.step === 'invalid'}
  <Card title={t('titles.invalidLink')} subtitle={t('errors.linkExpired')} step="invalid">
    <NavLink href={links.forgotPassword} label={t('actions.resetPassword')} />
  </Card>
{:else if current.step === 'done'}
  <Card title={t('titles.resetPassword')} step="done">
    <Messages error={null} notice={current.notice} />
    <NavLink href={links.signIn} label={t('actions.signIn')} />
  </Card>
{:else}
  <Card title={t('titles.resetPassword')} step="form">
    <Form onsubmit={() => void flow.submit()}>
      <Messages error={current.error} notice={null} />
      <PasswordField
        label={t('labels.newPassword')}
        name="new-password"
        autocomplete="new-password"
        value={current.values.password}
        onchange={(value) => flow.setField('password', value)}
        error={current.fieldErrors.password}
        errorValues={{ min: minPasswordLength }}
      />
      {#if current.values.password}
        <StrengthMeter score={strength.score} label={strength.label} />
      {/if}
      <PasswordField
        label={t('labels.confirmPassword')}
        name="confirm-password"
        autocomplete="new-password"
        value={current.values.confirmPassword}
        onchange={(value) => flow.setField('confirmPassword', value)}
        error={current.fieldErrors.confirmPassword}
      />
      <Button busy={current.status === 'submitting'}>{t('actions.setPassword')}</Button>
    </Form>
  </Card>
{/if}
