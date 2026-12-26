<script lang="ts">
import { type SignInMethod, signInMethods } from '@authward/ui-core'
import Button from '../Button.svelte'
import { useAuthUI } from '../context.js'

/** Buttons for the other ways to sign in that are on, each with a form of its own. */
const props: { onpick: (method: SignInMethod) => void } = $props()
const ui = useAuthUI()
const methods = $derived(signInMethods(ui().features))
</script>

{#if methods.length > 0}
  <div class="ag-providers">
    {#each methods as method (method.id)}
      <Button type="button" variant="secondary" onclick={() => props.onpick(method.id)}>
        {ui().t(method.label)}
      </Button>
    {/each}
  </div>
{/if}
