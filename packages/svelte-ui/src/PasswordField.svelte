<!-- @component
A password input with an eye button inside it that shows and hides what was typed.
-->
<script lang="ts">
import { passwordIcons } from '@authward/ui-core'
import { useAuthUI } from './context.js'
import Field from './Field.svelte'
import type { FieldProps } from './field-props.js'

/** A password input with an eye button inside it that shows and hides what was typed. */
const props: Omit<FieldProps, 'type' | 'action'> = $props()
const ui = useAuthUI()
let shown = $state(false)
const label = $derived(ui().t(shown ? 'actions.hidePassword' : 'actions.showPassword'))
</script>

<Field {...props} type={shown ? 'text' : 'password'}>
  {#snippet action()}
    <button
      type="button"
      class="ag-input-action"
      aria-pressed={shown ? 'true' : 'false'}
      title={label}
      onclick={() => {
        shown = !shown
      }}
      ><svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        {#each shown ? passwordIcons.hide : passwordIcons.show as d (d)}<path {d} />{/each}
      </svg><span class="ag-sr-only">{label}</span></button
    >
  {/snippet}
</Field>
