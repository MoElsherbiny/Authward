<script lang="ts">
import type { Snippet } from 'svelte'
import { useAuthUI } from './context.js'

/** A native modal dialog, which keeps focus inside and gives it back when it closes. */
const props: { label: string; onclose: () => void; children?: Snippet } = $props()
const ui = useAuthUI()
let element: HTMLDialogElement | undefined = $state()
$effect(() => {
  const dialog = element
  dialog?.showModal?.()
  return () => dialog?.close?.()
})
</script>

<dialog
  bind:this={element}
  class={ui().cx('dialog')}
  aria-label={props.label}
  oncancel={(event) => {
    event.preventDefault()
    props.onclose()
  }}
>
  {@render props.children?.()}
</dialog>
