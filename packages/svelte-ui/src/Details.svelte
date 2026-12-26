<script lang="ts">
/** Facts about a request, as pairs of a label and a value. Unknown ones are left out. */
const props: { rows: readonly (readonly [string, string | null])[] } = $props()
const rows = $derived(props.rows.filter(([, value]) => value !== null && value !== ''))
</script>

{#if rows.length > 0}
  <dl class="ag-details">
    {#each rows as [label, value] (label)}
      <div><dt>{label}</dt><dd>{value}</dd></div>
    {/each}
  </dl>
{/if}
