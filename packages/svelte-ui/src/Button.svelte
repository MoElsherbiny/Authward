<!-- @component
A button that shows progress and can't be pressed twice while busy.
-->
<script lang="ts">
import type { Snippet } from 'svelte'
import { useAuthUI } from './context.js'

/** A button that shows progress and can't be pressed twice while busy. */
const props: {
  busy?: boolean | undefined
  disabled?: boolean | undefined
  variant?: 'primary' | 'secondary' | 'danger' | undefined
  type?: 'submit' | 'button' | undefined
  onclick?: (() => void) | undefined
  children?: Snippet
} = $props()
const ui = useAuthUI()
</script>

<button
  type={props.type ?? 'submit'}
  class={ui().cx('button')}
  data-variant={props.variant ?? 'primary'}
  disabled={Boolean(props.busy || props.disabled)}
  aria-busy={props.busy ? 'true' : undefined}
  onclick={() => props.onclick?.()}
>
  {#if props.busy}<span class="ag-spinner" aria-hidden="true"></span>{/if}{@render props.children?.()}
</button>
