<!-- @component
"Send again", which waits with a countdown between sends.
-->
<script lang="ts">
import Button from './Button.svelte'
import { useAuthUI } from './context.js'

/** "Send again", which waits with a countdown between sends. */
const props: {
  /** Seconds to wait, from the flow's state. */
  resendIn: number
  busy?: boolean | undefined
  onsend: () => void
  /** The wording when it can be pressed. Default "Send again". */
  label?: string | undefined
} = $props()
const ui = useAuthUI()
const waiting = $derived(props.resendIn > 0)
const text = $derived(
  waiting
    ? ui().t('actions.resendIn', { seconds: props.resendIn })
    : (props.label ?? ui().t('actions.resend')),
)
</script>

<Button type="button" variant="secondary" disabled={waiting || props.busy} onclick={props.onsend}>
  {text}
</Button>
