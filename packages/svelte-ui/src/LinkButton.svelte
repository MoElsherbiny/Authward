<!-- @component
A button that reads like a link, for a step back or another way.
-->
<script lang="ts">
import { useAuthUI } from './context.js'

/** A button that reads like a link, for a step back or another way. */
const props: { label: string; onclick: () => void } = $props()
const ui = useAuthUI()
</script>

<button type="button" class={ui().cx('link')} onclick={() => props.onclick()}>{props.label}</button>
