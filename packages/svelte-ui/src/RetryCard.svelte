<script lang="ts">
import { type FlowError } from '@authward/ui-core'
import Button from './Button.svelte'
import Card from './Card.svelte'
import { useAuthUI } from './context.js'
import Messages from './Messages.svelte'
import Stack from './Stack.svelte'

/** Says why a page couldn't load, with a button to try again. */
const props: { error: FlowError | null; onretry: () => void } = $props()
const ui = useAuthUI()
</script>

<Card title={ui().t('titles.requestFailed')} step="error">
  <Stack>
    <Messages error={props.error} notice={null} />
    <Button type="button" onclick={props.onretry}>{ui().t('actions.tryAgain')}</Button>
  </Stack>
</Card>
