<!-- @component
Shows the flow's error (announced at once) or notice (announced politely).
-->
<script lang="ts">
import { errorText, type FlowError, type MessageKey, retryText } from '@authward/ui-core'
import { useAuthUI } from './context.js'

/** Shows the flow's error (announced at once) or notice (announced politely). */
const props: {
  error: FlowError | null
  notice: MessageKey | null
  values?: Readonly<Record<string, string | number>> | undefined
} = $props()
const ui = useAuthUI()
const wait = $derived(retryText(ui().t, props.error))
</script>

<div role="alert">
  {#if props.error}
    <p class={ui().cx('alert')} data-tone="error">{errorText(ui().t, props.error, props.values)}</p>
  {/if}
</div>
<!-- Outside the alert, so a screen reader isn't told about every second. -->
{#if wait}<p class={ui().cx('hint')} aria-hidden="true">{wait}</p>{/if}
<div role="status">
  {#if props.notice}
    <p class={ui().cx('alert')} data-tone="success">{ui().t(props.notice, props.values)}</p>
  {/if}
</div>
