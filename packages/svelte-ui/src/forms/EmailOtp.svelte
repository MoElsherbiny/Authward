<!-- @component
Sign in with a one-time code sent by email. Needs the `emailOTP` plugin.
-->
<script lang="ts">
import { emailOtpFlow, oneTimeCodeWording, settingsKey } from '@authward/ui-core'
import { useAuthUI } from '../context.js'
import { remake } from '../use-flow.svelte.js'
import OneTimeCode from './OneTimeCode.svelte'

/** Sign in with a one-time code sent by email. Needs the `emailOTP` plugin. */
const props: {
  /** Fills in the email field, such as the address a sign-in just used. */
  email?: string | null | undefined
  /** Runs once the user is signed in, such as to navigate away. */
  onsignedin?: (() => void) | undefined
  /** Shows a way back to the other ways to sign in. */
  onback?: (() => void) | undefined
} = $props()
const ui = useAuthUI()
const key = $derived(settingsKey(props.email))
const flow = $derived(remake(key, () => emailOtpFlow(ui().client, { address: props.email })))
</script>

<OneTimeCode
  {flow}
  words={oneTimeCodeWording.email}
  onsignedin={props.onsignedin}
  onback={props.onback}
/>
