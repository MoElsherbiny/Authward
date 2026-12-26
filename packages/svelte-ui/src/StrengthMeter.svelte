<!-- @component
A password strength bar with a text label for screen readers and everyone else.
-->
<script lang="ts">
import { useAuthUI } from './context.js'

/** A password strength bar with a text label for screen readers and everyone else. */
const props: { score: number; label: string } = $props()
const ui = useAuthUI()
</script>

<div class={ui().cx('field')}>
  <div class="ag-meter" aria-hidden="true">
    <span style:inline-size="{(props.score / 4) * 100}%"></span>
  </div>
  <p class={ui().cx('hint')} aria-live="polite">
    {ui().t('labels.passwordStrength')}: {ui().t(props.label)}
  </p>
</div>
