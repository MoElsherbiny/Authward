<script lang="ts">
import type { PasskeyItem } from '@authward/ui-core'
import Button from '../Button.svelte'
import ConfirmButton from '../ConfirmButton.svelte'
import { useAuthUI } from '../context.js'
import Field from '../Field.svelte'
import Form from '../Form.svelte'
import ListItem from '../ListItem.svelte'

/** One passkey: its name and kind, with rename and remove. */
const props: {
  item: PasskeyItem
  busy: boolean
  locked: boolean
  onrename: (name: string) => Promise<boolean>
  onremove: () => void
} = $props()
const ui = useAuthUI()
const t = $derived(ui().t)
let draft: string | null = $state(null)
function save(): void {
  void props.onrename(draft ?? '').then((done) => {
    if (done) draft = null
  })
}
</script>

{#if draft !== null}
  <li class="ag-item">
    <Form onsubmit={save}>
      <Field
        label={t('labels.passkeyName')}
        value={draft}
        maxlength={100}
        onchange={(value) => {
          draft = value
        }}
      />
      <span class="ag-row">
        <Button busy={props.busy}>{t('actions.save')}</Button>
        <Button
          type="button"
          variant="secondary"
          onclick={() => {
            draft = null
          }}
        >{t('actions.cancel')}</Button>
      </span>
    </Form>
  </li>
{:else}
  <ListItem
    title={props.item.name ?? t('titles.passkeys')}
    detail={t(props.item.backedUp ? 'labels.synced' : 'labels.thisKeyOnly')}
  >
    <Button
      type="button"
      variant="secondary"
      disabled={props.locked}
      onclick={() => {
        draft = props.item.name ?? ''
      }}
    >{t('actions.rename')}</Button>
    <ConfirmButton
      label={t('actions.remove')}
      busy={props.busy}
      disabled={props.locked}
      onconfirm={props.onremove}
    />
  </ListItem>
{/if}
