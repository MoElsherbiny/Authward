<!-- @component
Copies a secret to the clipboard and says so. The text itself is never logged.
-->
<script lang="ts">
import Button from './Button.svelte'
import { useAuthUI } from './context.js'

/** Copies a secret to the clipboard and says so. The text itself is never logged. */
const props: { text: string } = $props()
const ui = useAuthUI()
let copied = $state(false)
function copy(): void {
  const write = globalThis.navigator?.clipboard?.writeText(props.text)
  void write
    ?.then(() => {
      copied = true
    })
    .catch(() => {
      copied = false
    })
}
</script>

<Button type="button" variant="secondary" onclick={copy}>{ui().t(copied ? 'actions.copied' : 'actions.copy')}</Button>
