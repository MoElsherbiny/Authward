<!-- @component
Gives someone who signed up without a password their first one.
-->
<script lang="ts">
import { setPasswordFlow, settingsKey } from '@authward/ui-core'
import Button from '../Button.svelte'
import Card from '../Card.svelte'
import { useAuthUI } from '../context.js'
import Form from '../Form.svelte'
import Messages from '../Messages.svelte'
import PasswordField from '../PasswordField.svelte'
import StrengthMeter from '../StrengthMeter.svelte'
import { remake, useFlowState } from '../use-flow.svelte.js'

/** Gives someone who signed up without a password their first one. */
const ui = useAuthUI()
const min = $derived(ui().minPasswordLength)
const key = $derived(settingsKey(min))
const flow = $derived(remake(key, () => setPasswordFlow(ui().client, { minPasswordLength: min })))
const live = useFlowState(() => flow)
const current = $derived(live.current)
const t = $derived(ui().t)
// Reading the password makes the meter update as the user types.
const strength = $derived.by(() => {
  void current.values.newPassword
  return flow.strength()
})
</script>

{#if current.step === 'done'}
  <Card title={t('titles.passwordSet')} step="done">
    <Messages error={null} notice={current.notice} />
  </Card>
{:else}
  <Card title={t('titles.setPassword')} subtitle={t('hints.setPassword')} step="form">
    <Form onsubmit={() => void flow.submit()}>
      <Messages error={current.error} notice={null} />
      <PasswordField
        label={t('labels.newPassword')}
        name="new-password"
        autocomplete="new-password"
        value={current.values.newPassword}
        onchange={(value) => flow.setField('newPassword', value)}
        error={current.fieldErrors.newPassword}
        errorValues={{ min }}
      />
      {#if current.values.newPassword}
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
      <Button busy={current.status === 'submitting'}>{t('actions.choosePassword')}</Button>
    </Form>
  </Card>
{/if}
