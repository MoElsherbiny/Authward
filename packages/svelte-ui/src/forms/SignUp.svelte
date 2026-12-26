<!-- @component
Sign-up with a provider, with a password and a strength meter, or by email or phone.
-->
<script lang="ts">
import { type SignInMethod, settingsKey, signInOptionsFlow, signUpFlow } from '@authward/ui-core'
import Card from '../Card.svelte'
import { useAuthUI } from '../context.js'
import Messages from '../Messages.svelte'
import NavLink from '../NavLink.svelte'
import ResendButton from '../ResendButton.svelte'
import Stack from '../Stack.svelte'
import { remake, useDone, useFlowState } from '../use-flow.svelte.js'
import MethodButtons from './MethodButtons.svelte'
import MethodScreen from './MethodScreen.svelte'
import ProviderButtons from './ProviderButtons.svelte'
import SignUpForm from './SignUpForm.svelte'
import TwoFactor from './TwoFactor.svelte'

/** Sign-up with a provider, with a password and a strength meter, or by email or phone. */
const props: {
  /** Runs once the user is signed in, such as to navigate away. */
  onsignedin?: (() => void) | undefined
  /** Ask for the password twice. Default `true`. */
  confirmPassword?: boolean | undefined
  /** The address to start with, such as `route.email`. */
  email?: string | null | undefined
} = $props()
const ui = useAuthUI()
const features = $derived(ui().features)
const confirm = $derived(props.confirmPassword ?? true)
const key = $derived(
  settingsKey(
    confirm,
    props.email,
    ui().callbackURL,
    ui().errorCallbackURL,
    ui().minPasswordLength,
    features,
  ),
)
const flow = $derived(
  remake(key, () => {
    const { client, callbackURL, minPasswordLength } = ui()
    return signUpFlow(client, {
      callbackURL,
      minPasswordLength,
      confirmPassword: confirm,
      email: props.email,
      username: features.username,
    })
  }),
)
const options = $derived(
  remake(key, () => {
    const { client, callbackURL, errorCallbackURL } = ui()
    return signInOptionsFlow(client, { callbackURL, errorCallbackURL })
  }),
)
const live = useFlowState(() => flow)
const current = $derived(live.current)
const t = $derived(ui().t)
const other = useFlowState(() => options)
const links = $derived(ui().links)
const withForm = $derived(features.password && features.signUp)
let method: SignInMethod | null = $state(null)
useDone(
  () => (other.current.step === 'done' ? 'done' : current.step),
  () => props.onsignedin?.(),
)
</script>

{#if other.current.data}
  <TwoFactor
    challenge={other.current.data}
    onsignedin={props.onsignedin}
    oncancel={() => options.reset()}
  />
{:else if current.step === 'check-email'}
  <Card title={t('titles.checkEmail')} step="check-email">
    <Stack>
      <Messages error={current.error} notice={current.notice} />
      <ResendButton
        resendIn={current.resendIn}
        busy={current.status === 'submitting'}
        onsend={() => void flow.resend()}
      />
      <NavLink href={links.signIn} label={t('actions.signIn')} />
    </Stack>
  </Card>
{:else if current.step === 'done' || current.step === 'signed-up'}
  <Card title={t(current.step === 'done' ? 'titles.done' : 'titles.signIn')} step={current.step}>
    <NavLink href={links.signIn} label={t('actions.signIn')} />
  </Card>
{:else if method}
  <MethodScreen
    {method}
    email={current.values.email}
    onback={() => {
      method = null
    }}
    onsignedin={props.onsignedin}
  />
{:else}
  <Card title={t('titles.signUp')} step="form">
    <Stack>
      <ProviderButtons flow={options} offerPasskey={false} />
      {#if withForm && features.providers.length > 0}<p class={ui().cx('divider')}>{t('labels.or')}</p>{/if}
      {#if withForm}<SignUpForm {flow} {confirm} />{/if}
      <MethodButtons
        onpick={(picked) => {
          method = picked
        }}
      />
      <NavLink href={links.signIn} label={t('actions.haveAccount')} />
    </Stack>
  </Card>
{/if}
