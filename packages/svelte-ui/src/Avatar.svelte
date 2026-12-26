<!-- @component
A round picture, or initials when there is no safe `https` picture.
-->
<script lang="ts">
import { initials, safeLogo } from '@authward/ui-core'

/** A round picture, or initials when there is no safe `https` picture. */
const props: {
  name?: string | null | undefined
  email?: string | null | undefined
  image?: string | null | undefined
} = $props()
const src = $derived(safeLogo(props.image))
</script>

{#if src}
  <img class="ag-avatar" {src} alt="" referrerpolicy="no-referrer" />
{:else}
  <span class="ag-avatar" aria-hidden="true">{initials(props.name, props.email)}</span>
{/if}
