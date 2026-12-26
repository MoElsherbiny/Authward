<!-- @component
A form that never reloads the page and never lets the browser's own popups take over.
-->
<script lang="ts">
import type { Snippet } from 'svelte'
import { useAuthUI } from './context.js'

/** A form that never reloads the page and never lets the browser's own popups take over. */
const props: { onsubmit: () => void; children?: Snippet } = $props()
const ui = useAuthUI()
</script>

<form
  class={ui().cx('form')}
  novalidate
  onsubmit={(event) => {
    event.preventDefault()
    props.onsubmit()
  }}
>
  {@render props.children?.()}
</form>
