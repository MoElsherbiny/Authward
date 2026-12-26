<!-- @component
A link to another screen, shown only when the app gave a safe address (no `javascript:`).
-->
<script lang="ts">
import { safeLinkHref } from '@authward/ui-core'
import { useAuthUI } from './context.js'

/** A link to another screen, shown only when the app gave a safe address (no `javascript:`). */
const props: { href: string | undefined; label: string } = $props()
const ui = useAuthUI()
const href = $derived(safeLinkHref(props.href))
</script>

{#if href}<a class={ui().cx('link')} {href}>{props.label}</a>{/if}
