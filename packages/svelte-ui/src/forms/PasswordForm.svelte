<script lang="ts">
import { type SignInFlow } from '@authward/ui-core'
import Button from '../Button.svelte'
import { useAuthUI } from '../context.js'
import Field from '../Field.svelte'
import Form from '../Form.svelte'
import Messages from '../Messages.svelte'
import NavLink from '../NavLink.svelte'
import PasswordField from '../PasswordField.svelte'
import ResendButton from '../ResendButton.svelte'
import { useFlowState } from '../use-flow.svelte.js'

/** The email or username and password part of the sign-in screen. */
const props: { flow: SignInFlow; offerPasskey: boolean } = $props()
const ui = useAuthUI()
const flow = $derived(props.flow)
const live = useFlowState(() => flow)
const current = $derived(live.current)
const t = $derived(ui().t)
const username = $derived(ui().features.username)
const busy = $derived(current.status === 'submitting')
// Reading the error makes this follow the flow.
const canResend = $derived(current.resendIn > 0 || (current.error !== null && flow.canResend()))
</script>

<Form onsubmit={() => void flow.submit()}>
  <Messages error={current.error} notice={current.notice} />
  {#if canResend}
    <ResendButton
      label={t('actions.resendVerification')}
      resendIn={current.resendIn}
      {busy}
      onsend={() => void flow.resendVerification()}
    />
  {/if}
  <Field
    label={t(username ? 'labels.emailOrUsername' : 'labels.email')}
    type={username ? 'text' : 'email'}
    name="email"
    autocomplete={props.offerPasskey ? 'username webauthn' : 'username'}
    inputmode="email"
    value={current.values.email}
    onchange={(value) => flow.setField('email', value)}
    error={current.fieldErrors.email}
  />
  <PasswordField
    label={t('labels.password')}
    name="password"
    autocomplete="current-password"
    value={current.values.password}
    onchange={(value) => flow.setField('password', value)}
    error={current.fieldErrors.password}
  />
  <div class="ag-row">
    <NavLink href={ui().links.forgotPassword} label={t('actions.forgotPassword')} />
  </div>
  <Button {busy}>{t('actions.signIn')}</Button>
</Form>
