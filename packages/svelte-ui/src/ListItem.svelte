<script lang="ts">
import type { Snippet } from 'svelte'
import { useAuthUI } from './context.js'

/** One row of a list: text on one side, actions on the other. */
const props: {
  title?: string | undefined
  /** Richer content for the title, such as an avatar beside the name. */
  lead?: Snippet | undefined
  detail?: string | null | undefined
  /** Richer content for the detail line, such as a badge. */
  badge?: Snippet | undefined
  children?: Snippet | undefined
} = $props()
const ui = useAuthUI()
</script>

<li class="ag-item">
  <span class="ag-item-text">
    <span class={ui().cx('label')}>{#if props.lead}{@render props.lead()}{:else}{props.title}{/if}</span>
    {#if props.badge}
      <span class={ui().cx('hint')}>{@render props.badge()}</span>
    {:else if props.detail}
      <span class={ui().cx('hint')}>{props.detail}</span>
    {/if}
  </span>
  {#if props.children}<span class="ag-row">{@render props.children()}</span>{/if}
</li>
