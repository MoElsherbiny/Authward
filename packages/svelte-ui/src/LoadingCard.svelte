<script lang="ts">
import Card from './Card.svelte'
import { useAuthUI } from './context.js'

/** The loading line of a page that reads something first. */
const props: { title: string } = $props()
const ui = useAuthUI()
</script>

<Card title={props.title} step="loading">
  <p class={ui().cx('hint')} role="status">{ui().t('labels.loading')}</p>
</Card>
