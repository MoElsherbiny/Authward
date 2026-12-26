<!-- @component
Sign in with a one-time code sent by text message. Needs the `phoneNumber` plugin.
-->
<script lang="ts">
import { oneTimeCodeWording, phoneOtpFlow } from '@authward/ui-core'
import { useAuthUI } from '../context.js'
import OneTimeCode from './OneTimeCode.svelte'

/** Sign in with a one-time code sent by text message. Needs the `phoneNumber` plugin. */
const props: {
  /** Runs once the user is signed in, such as to navigate away. */
  onsignedin?: (() => void) | undefined
  /** Shows a way back to the other ways to sign in. */
  onback?: (() => void) | undefined
} = $props()
const ui = useAuthUI()
const flow = phoneOtpFlow(ui().client)
</script>

<OneTimeCode
  {flow}
  words={oneTimeCodeWording.phone}
  onsignedin={props.onsignedin}
  onback={props.onback}
/>
