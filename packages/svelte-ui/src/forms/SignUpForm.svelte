<script lang="ts">
import { type SignUpFlow } from '@authward/ui-core'
import Button from '../Button.svelte'
import { useAuthUI } from '../context.js'
import Field from '../Field.svelte'
import Form from '../Form.svelte'
import Messages from '../Messages.svelte'
import PasswordField from '../PasswordField.svelte'
import StrengthMeter from '../StrengthMeter.svelte'
import { useFlowState } from '../use-flow.svelte.js'

/** The name, email and password part of the sign-up screen. */
const props: { flow: SignUpFlow; confirm: boolean } = $props()
const ui = useAuthUI()
const flow = $derived(props.flow)
const live = useFlowState(() => flow)
const current = $derived(live.current)
const t = $derived(ui().t)
const username = $derived(ui().features.username)
// Reading the password makes the meter update as the user types.
const strength = $derived.by(() => {
  void current.values.password
  return flow.strength()
})
</script>

<Form onsubmit={() => void flow.submit()}>
  <Messages error={current.error} notice={current.notice} />
  <Field
    label={t('labels.name')}
    name="name"
    autocomplete="name"
    value={current.values.name}
    onchange={(value) => flow.setField('name', value)}
    error={current.fieldErrors.name}
  />
  {#if username}
    <Field
      label={t('labels.username')}
      name="username"
      autocomplete="off"
      value={current.values.username}
      onchange={(value) => flow.setField('username', value)}
      error={current.fieldErrors.username}
    />
  {/if}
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
  <PasswordField
    label={t('labels.password')}
    name="new-password"
    autocomplete="new-password"
    value={current.values.password}
    onchange={(value) => flow.setField('password', value)}
    error={current.fieldErrors.password}
    errorValues={{ min: ui().minPasswordLength }}
  />
  {#if current.values.password}
    <StrengthMeter score={strength.score} label={strength.label} />
  {/if}
  {#if props.confirm}
    <PasswordField
      label={t('labels.confirmPassword')}
      name="confirm-password"
      autocomplete="new-password"
      value={current.values.confirmPassword}
      onchange={(value) => flow.setField('confirmPassword', value)}
      error={current.fieldErrors.confirmPassword}
    />
  {/if}
  <Button busy={current.status === 'submitting'}>{t('actions.signUp')}</Button>
</Form>
