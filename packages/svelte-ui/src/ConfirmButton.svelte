<!-- @component
A button for a step that can't be undone. The first press arms it and the label asks for a second press, so one stray tap never signs out a device or removes a passkey.
-->
<script lang="ts">
import Button from './Button.svelte'
import { useAuthUI } from './context.js'

/**
 * A button for a step that can't be undone. The first press arms it and the label asks
 * for a second press, so one stray tap never signs out a device or removes a passkey.
 */
const props: {
  label: string
  busy?: boolean | undefined
  disabled?: boolean | undefined
  onconfirm: () => void
} = $props()
const ui = useAuthUI()
let armed = $state(false)
function press(): void {
  if (!armed) {
    armed = true
    return
  }
  armed = false
  props.onconfirm()
}
</script>

<Button
  type="button"
  variant={armed ? 'danger' : 'secondary'}
  busy={props.busy}
  disabled={props.disabled}
  onclick={press}
>{armed ? ui().t('actions.confirmAgain') : props.label}</Button>
