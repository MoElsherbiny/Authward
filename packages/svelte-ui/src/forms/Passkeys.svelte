<!-- @component
Lists the user's passkeys and lets them add, rename and remove them.
-->
<script lang="ts">
import { passkeysFlow, type RegisterPasskey, settingsKey } from '@authward/ui-core'
import Button from '../Button.svelte'
import Card from '../Card.svelte'
import { useAuthUI } from '../context.js'
import Field from '../Field.svelte'
import Form from '../Form.svelte'
import ListStatus from '../ListStatus.svelte'
import { remake, useListState } from '../use-flow.svelte.js'
import PasskeyRow from './PasskeyRow.svelte'

/** Lists the user's passkeys and lets them add, rename and remove them. */
const props: {
  /**
   * Runs the browser's passkey prompt, such as
   * `(options) => addPasskey(client, options)` from `@authward/passkey/client`.
   * Default: the provider's `passkey.register`. Without either, adding is turned off.
   */
  register?: RegisterPasskey | undefined
} = $props()
const ui = useAuthUI()
const register = $derived(props.register ?? ui().passkey.register)
const key = $derived(settingsKey(register !== undefined))
const flow = $derived(remake(key, () => passkeysFlow(ui().client, { register })))
const live = useListState(() => flow)
const current = $derived(live.current)
const t = $derived(ui().t)
const locked = $derived(current.pending !== null)
let name = $state('')
function add(): void {
  void flow.add(name).then((done) => {
    if (done) name = ''
  })
}
</script>

<Card title={t('titles.passkeys')} subtitle={t('hints.passkeys')} step="passkeys">
  <div class={ui().cx('form')}>
    <ListStatus state={current} />
    {#if current.items.length > 0}
      <ul class="ag-list">
        {#each current.items as item (item.id)}
          <PasskeyRow
            {item}
            busy={current.pending === item.id}
            {locked}
            onrename={(value) => flow.rename(item.id, value)}
            onremove={() => void flow.remove(item.id)}
          />
        {/each}
      </ul>
    {/if}
    {#if current.status === 'ready' && current.items.length === 0}
      <p class={ui().cx('hint')}>{t('labels.noPasskeys')}</p>
    {/if}
    {#if register}
      <Form onsubmit={add}>
        <Field
          label={t('labels.passkeyName')}
          name="passkey-name"
          maxlength={100}
          value={name}
          onchange={(value) => {
            name = value
          }}
        />
        <Button busy={current.pending === '+'} disabled={locked}>{t('actions.addPasskey')}</Button>
      </Form>
    {/if}
  </div>
</Card>
