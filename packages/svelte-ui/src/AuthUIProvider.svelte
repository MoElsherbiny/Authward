<!-- @component
Gives every screen inside it the client, the wording, the theme and the direction.
-->
<script lang="ts">
import { authUIValue, authwardStyles, droppedThemeValues, themeStyle } from '@authward/ui-core'
import type { Snippet } from 'svelte'
import { type AuthUIProviderProps, provideAuthUI } from './context.js'
import StepUpPrompt from './forms/StepUpPrompt.svelte'

const props: AuthUIProviderProps & { children?: Snippet } = $props()
const value = $derived(authUIValue(props))
const style = $derived(
  Object.entries(themeStyle(props.theme))
    .map(([name, color]) => `${name}:${color}`)
    .join(';'),
)
const dropped = $derived(droppedThemeValues(props.theme).join(' '))
// Our own constant stylesheet, as HTML: text in a style tag is escaped on the server.
const sheet = $derived(
  `<style${props.nonce ? ` nonce="${props.nonce.replace(/[^\w+/=-]/g, '')}"` : ''}>${authwardStyles}</style>`,
)
provideAuthUI(() => value)
</script>

{#if !props.unstyled}
  <!-- biome-ignore lint/security/noAtHtml: a constant stylesheet and a filtered nonce -->
  {@html sheet}
{/if}
<div
  class="ag-root"
  dir={value.locale.dir}
  lang={value.locale.code}
  data-theme={props.colorScheme ?? 'system'}
  data-theme-dropped={dropped || undefined}
  style={style || undefined}
>
  {@render props.children?.()}
  <StepUpPrompt />
</div>
