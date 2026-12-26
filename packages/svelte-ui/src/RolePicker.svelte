<script lang="ts">
import { type MemberItem, rolesFor } from '@authward/ui-core'
import Button from './Button.svelte'
import { useAuthUI } from './context.js'
import { roleLabel } from './list-parts.js'
import Select from './Select.svelte'

/** A role picker that changes nothing until "Save", so browsing with the keyboard is safe. */
const props: {
  item: MemberItem
  roles: readonly string[]
  locked: boolean
  busy: boolean
  onsave: (role: string) => Promise<boolean>
} = $props()
const ui = useAuthUI()
const t = $derived(ui().t)
let picked: string | null = $state(null)
const role = $derived(picked ?? props.item.role)
const options = $derived(
  rolesFor(props.roles, props.item.role).map((value) => ({ value, label: roleLabel(t, value) })),
)
async function save(): Promise<void> {
  await props.onsave(role)
  picked = null
}
</script>

<Select
  label={t('labels.roleOf', { name: props.item.name })}
  hideLabel
  value={role}
  {options}
  disabled={props.locked}
  onchange={(value) => {
    picked = value
  }}
/>
{#if role !== props.item.role}
  <Button type="button" busy={props.busy} disabled={props.locked} onclick={() => void save()}>
    {t('actions.save')}
  </Button>
{/if}
