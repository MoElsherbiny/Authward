<script lang="ts">
import type { Snippet } from 'svelte'
import { useAuthUI } from './context.js'

/** The same column a form uses, for parts that send nothing by themselves. */
const props: { children?: Snippet } = $props()
const ui = useAuthUI()
</script>

<div class={ui().cx('form')}>{@render props.children?.()}</div>
