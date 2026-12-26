<!-- @component
A labeled native select, so keyboards and screen readers get the platform's own control.
-->
<script lang="ts">
import { useAuthUI } from './context.js'
import type { SelectOption } from './list-parts.js'

/** A labeled native select, so keyboards and screen readers get the platform's own control. */
const props: {
  label: string
  value: string
  options: readonly SelectOption[]
  onchange: (value: string) => void
  disabled?: boolean | undefined
  hideLabel?: boolean | undefined
} = $props()
const ui = useAuthUI()
const id = $props.id()
let element: HTMLSelectElement | undefined = $state()
// Pick the option through the element, so no `value` attribute lands in the markup.
$effect(() => {
  const index = props.options.findIndex((option) => option.value === props.value)
  if (element) element.selectedIndex = index
})
</script>

<div class={ui().cx('field')}>
  <label class={props.hideLabel ? 'ag-sr-only' : ui().cx('label')} for={id}>{props.label}</label>
  <select
    {id}
    class={ui().cx('input')}
    bind:this={element}
    disabled={props.disabled}
    onchange={(event) => props.onchange(event.currentTarget.value)}
  >
    {#each props.options as option (option.value)}
      <option value={option.value}>{option.label}</option>
    {/each}
  </select>
</div>
