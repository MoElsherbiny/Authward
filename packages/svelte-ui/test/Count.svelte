<script lang="ts">
import type { ListBase } from '@authward/ui-core'
import { untrack } from 'svelte'
import { useListState } from '../src'

const props: { flow: ListBase<unknown> } = $props()
const live = useListState(untrack(() => props.flow))
</script>

<p>{live.current.status}:{live.current.items.length}</p>
