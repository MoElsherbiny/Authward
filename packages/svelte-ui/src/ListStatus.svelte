<script lang="ts">
import type { ListState } from '@authward/ui-core'
import { useAuthUI } from './context.js'
import Messages from './Messages.svelte'

/** A list's messages and loading line, shared by the list screens. */
const props: { state: ListState<unknown> } = $props()
const ui = useAuthUI()
</script>

<Messages error={props.state.error} notice={props.state.notice} />
{#if props.state.status === 'loading' && props.state.items.length === 0}
  <p class={ui().cx('hint')} role="status">{ui().t('labels.loading')}</p>
{/if}
