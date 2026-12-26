<!-- @component
Sign-in with everything the server has on: social providers, a passkey, the password, a link or code by email, a code by text message and single sign-on. The two-factor step follows whichever way someone picked.
-->
<script lang="ts">
import {
  type FlowError,
  type OneTapSettings,
  type SignInMethod,
  settingsKey,
  signInFlow,
  signInOptionsFlow,
} from '@authward/ui-core'
import { untrack } from 'svelte'
import Card from '../Card.svelte'
import { useAuthUI } from '../context.js'
import Messages from '../Messages.svelte'
import NavLink from '../NavLink.svelte'
import Stack from '../Stack.svelte'
import { remake, useDone, useFlowState } from '../use-flow.svelte.js'
import MethodButtons from './MethodButtons.svelte'
import MethodScreen from './MethodScreen.svelte'
import PasswordForm from './PasswordForm.svelte'
import ProviderButtons from './ProviderButtons.svelte'
import TwoFactor from './TwoFactor.svelte'

/**
 * Sign-in with everything the server has on: social providers, a passkey, the password, a
 * link or code by email, a code by text message and single sign-on. The two-factor step
 * follows whichever way someone picked, when their account has it on.
 */
const props: {
  /** Runs once the user is signed in, such as to navigate away. */
  onsignedin?: (() => void) | undefined
  /** Offer "trust this device" on the two-factor step. Default: when the server can. */
  offerTrustDevice?: boolean | undefined
  /** The address to start with, such as `route.email`. */
  email?: string | null | undefined
  /** An error to start with, such as `route.error` after a redirect. */
  error?: FlowError | null | undefined
  /**
   * Shows Google One Tap while the form shows. Off by default. Give it your Google client id, the
   * same one `google()` has on the server.
   */
  oneTap?: OneTapSettings | undefined
} = $props()
const ui = useAuthUI()
const features = $derived(ui().features)
const key = $derived(
  settingsKey(props.email, props.error, ui().callbackURL, ui().errorCallbackURL, features),
)
const flow = $derived(
  remake(key, () => {
    const { client, callbackURL } = ui()
    const { email, error } = props
    return signInFlow(client, { callbackURL, email, error, username: features.username })
  }),
)
const options = $derived(
  remake(key, () => {
    const { client, callbackURL, errorCallbackURL, passkey } = ui()
    return signInOptionsFlow(client, { callbackURL, errorCallbackURL, passkey: passkey.signIn })
  }),
)
const live = useFlowState(() => flow)
const current = $derived(live.current)
const t = $derived(ui().t)
const other = useFlowState(() => options)
const links = $derived(ui().links)
const offerPasskey = $derived(features.passkey && ui().passkey.signIn !== undefined)
const challenge = $derived(current.data ?? other.current.data)
const hasButtons = $derived(features.providers.length > 0 || offerPasskey)
let method: SignInMethod | null = $state(null)
useDone(
  () => (other.current.step === 'done' ? 'done' : current.step),
  () => props.onsignedin?.(),
)
// Offers passkeys in the email field's autofill while the form shows.
$effect(() => {
  if (offerPasskey) void options.autofill()
})
// Shows Google One Tap while the form shows. Equal settings that only look new don't prompt again.
const oneTapKey = $derived(settingsKey(props.oneTap))
$effect(() => {
  const [now, beside] = [options, flow, oneTapKey]
  return untrack(() => now.oneTap(props.oneTap, beside))
})
function restart(): void {
  flow.restart()
  options.reset()
}
</script>

{#if challenge}
  <TwoFactor
    {challenge}
    onsignedin={props.onsignedin}
    oncancel={restart}
    offerTrustDevice={props.offerTrustDevice}
  />
{:else if current.step === 'done' || other.current.step === 'done'}
  <Card title={t('titles.done')} step="done" />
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
  <Card title={t('titles.signIn')} step="credentials">
    <Stack>
      {#if !features.password}<Messages error={current.error} notice={current.notice} />{/if}
      <ProviderButtons flow={options} {offerPasskey} />
      {#if features.password && hasButtons}<p class={ui().cx('divider')}>{t('labels.or')}</p>{/if}
      {#if features.password}<PasswordForm {flow} {offerPasskey} />{/if}
      <MethodButtons
        onpick={(picked) => {
          method = picked
        }}
      />
      {#if !features.password || features.signUp}
        <NavLink href={links.signUp} label={t('actions.noAccount')} />
      {/if}
    </Stack>
  </Card>
{/if}
