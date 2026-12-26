<!-- @component
Sends the verification email again, such as after a sign-in said `EMAIL_NOT_VERIFIED`.
-->
<script lang="ts">
import { settingsKey, verifyEmailFlow } from '@authward/ui-core'
import { useAuthUI } from '../context.js'
import { remake } from '../use-flow.svelte.js'
import EmailLink from './EmailLink.svelte'

/** Sends the verification email again, such as after a sign-in said `EMAIL_NOT_VERIFIED`. */
const props: {
  /** Fills in the email field, such as the address a sign-in just used. */
  email?: string | null | undefined
  /** Shows a way back to the other ways to sign in. */
  onback?: (() => void) | undefined
} = $props()
const ui = useAuthUI()
const key = $derived(settingsKey(props.email, ui().callbackURL, ui().errorCallbackURL))
const flow = $derived(
  remake(key, () => {
    const { client, callbackURL } = ui()
    return verifyEmailFlow(client, { callbackURL, email: props.email })
  }),
)
</script>

<EmailLink {flow} title={ui().t('actions.verifyEmail')} onback={props.onback} />
