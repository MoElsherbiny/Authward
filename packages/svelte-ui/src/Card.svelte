<!-- @component
A screen's frame: heading, optional subtitle, content. The heading takes focus on step change.
-->
<script lang="ts">
import type { Snippet } from 'svelte'
import { tick } from 'svelte'
import { useAuthUI } from './context.js'

/** A screen's frame: heading, optional subtitle, content. The heading takes focus on step change. */
const props: {
  title: string
  subtitle?: string | undefined
  step?: string | undefined
  children?: Snippet
} = $props()
const ui = useAuthUI()
const cx = $derived(ui().cx)
const logo = $derived(ui().logo)
const titleId = $props.id()
let heading: HTMLHeadingElement | undefined = $state()
let first = true
$effect(() => {
  void props.step
  if (first) {
    first = false
    return
  }
  void tick().then(() => heading?.focus())
})
</script>

<section class={cx('card')} aria-labelledby={titleId} data-step={props.step}>
  {#if logo}<img class={cx('logo')} src={logo.src} alt={logo.alt} />{/if}
  <h2 class={cx('title')} id={titleId} bind:this={heading} tabindex="-1">{props.title}</h2>
  {#if props.subtitle}<p class={cx('subtitle')}>{props.subtitle}</p>{/if}
  {@render props.children?.()}
</section>
