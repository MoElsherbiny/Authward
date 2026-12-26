<!-- @component
Changes the password. The current one is required, and every field is cleared after.
-->
<script lang="ts">
import { changePasswordFlow, settingsKey } from '@authward/ui-core'
import Button from '../Button.svelte'
import Card from '../Card.svelte'
import { useAuthUI } from '../context.js'
import Form from '../Form.svelte'
import Messages from '../Messages.svelte'
import PasswordField from '../PasswordField.svelte'
import StrengthMeter from '../StrengthMeter.svelte'
import { remake, useFlowState } from '../use-flow.svelte.js'

/** Changes the password. The current one is required, and every field is cleared after. */
const ui = useAuthUI()
const minPasswordLength = $derived(ui().minPasswordLength)
const key = $derived(settingsKey(minPasswordLength))
const flow = $derived(remake(key, () => changePasswordFlow(ui().client, { minPasswordLength })))
const live = useFlowState(() => flow)
const current = $derived(live.current)
const t = $derived(ui().t)
let revokeOthers = $state(true)
// Reading the password makes the meter update as the user types.
const strength = $derived.by(() => {
  void current.values.newPassword
  return flow.strength()
})
</script>

<Card title={t('titles.changePassword')} step="password">
  <Form onsubmit={() => void flow.submit({ revokeOtherSessions: revokeOthers })}>
    <Messages error={current.error} notice={current.notice} />
    <PasswordField
      label={t('labels.currentPassword')}
      name="current-password"
      autocomplete="current-password"
      value={current.values.currentPassword}
      onchange={(value) => flow.setField('currentPassword', value)}
      error={current.fieldErrors.currentPassword}
    />
    <PasswordField
      label={t('labels.newPassword')}
      name="new-password"
      autocomplete="new-password"
      value={current.values.newPassword}
      onchange={(value) => flow.setField('newPassword', value)}
      error={current.fieldErrors.newPassword}
      errorValues={{ min: minPasswordLength }}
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
    <label class="ag-check"><input type="checkbox" bind:checked={revokeOthers} defaultChecked={true} />{t('labels.revokeOthers')}</label>
    <Button busy={current.status === 'submitting'}>{t('actions.changePassword')}</Button>
  </Form>
</Card>
