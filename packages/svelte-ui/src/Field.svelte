<!-- @component
A labeled input. Errors are tied to it with `aria-describedby` and `aria-invalid`.
-->
<script lang="ts">
import { onMount } from 'svelte'
import { useAuthUI } from './context.js'
import type { FieldProps } from './field-props.js'

/** A labeled input. Errors are tied to it with `aria-describedby` and `aria-invalid`. */
const props: FieldProps = $props()
const ui = useAuthUI()
const id = $props.id()
let input: HTMLInputElement | undefined = $state()
const describedBy = $derived(
  [props.error ? `${id}-error` : '', props.hint ? `${id}-hint` : ''].filter(Boolean).join(' '),
)
onMount(() => {
  if (props.autofocus) input?.focus()
})
</script>

<div class={ui().cx('field')}>
  <label class={ui().cx('label')} for={id}>{props.label}</label>
  <div class="ag-input-row">
    <input
      bind:this={input}
      {id}
      class={props.code ? `${ui().cx('input')} ag-code` : ui().cx('input')}
      name={props.name}
      type={props.type ?? 'text'}
      value={props.value}
      defaultValue={props.value}
      autocomplete={props.autocomplete as AutoFill | undefined}
      inputmode={props.inputmode}
      maxlength={props.maxlength}
      spellcheck="false"
      autocapitalize="none"
      aria-invalid={props.error ? 'true' : undefined}
      aria-describedby={describedBy || undefined}
      oninput={(event) => props.onchange(event.currentTarget.value)}
    />
    {@render props.action?.()}
  </div>
  {#if props.hint}<p class={ui().cx('hint')} id="{id}-hint">{props.hint}</p>{/if}
  {#if props.error}
    <p class={ui().cx('error')} id="{id}-error">{ui().t(props.error, props.errorValues)}</p>
  {/if}
</div>
