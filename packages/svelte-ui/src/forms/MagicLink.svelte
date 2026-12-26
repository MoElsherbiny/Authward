<!-- @component
Sign in with a link sent by email. Needs the `magicLink` plugin.
-->
<script lang="ts">
import { magicLinkFlow, settingsKey } from '@authward/ui-core'
import { useAuthUI } from '../context.js'
import { remake } from '../use-flow.svelte.js'
import EmailLink from './EmailLink.svelte'

/** Sign in with a link sent by email. Needs the `magicLink` plugin. */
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
    const { client, callbackURL, errorCallbackURL } = ui()
    return magicLinkFlow(client, { callbackURL, errorCallbackURL, email: props.email })
  }),
)
</script>

<EmailLink {flow} title={ui().t('titles.magicLink')} onback={props.onback} />
