<script lang="ts">
import Button from '../Button.svelte'
import CopyButton from '../CopyButton.svelte'
import { useAuthUI } from '../context.js'

/** Shows a new secret once, with copy, until the user says they saved it. */
const props: { secret: string; ondone: () => void } = $props()
const ui = useAuthUI()
const t = $derived(ui().t)
</script>

<section class={ui().cx('form')} aria-label={t('titles.newKey')}>
  <p class={ui().cx('label')}>{t('titles.newKey')}</p>
  <p class={ui().cx('hint')}>{t('hints.newKey')}</p>
  <code class="ag-secret">{props.secret}</code>
  <span class="ag-row">
    <CopyButton text={props.secret} />
    <Button type="button" onclick={props.ondone}>{t('actions.keySaved')}</Button>
  </span>
</section>
