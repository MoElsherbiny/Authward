<script lang="ts">
import { type CreateApiKeyFlow, KEY_LIFETIMES } from '@authward/ui-core'
import { untrack } from 'svelte'
import Button from '../Button.svelte'
import { useAuthUI } from '../context.js'
import Field from '../Field.svelte'
import Form from '../Form.svelte'
import Messages from '../Messages.svelte'
import Select from '../Select.svelte'
import { useFlowState } from '../use-flow.svelte.js'
import ApiKeySecret from './ApiKeySecret.svelte'

/** Names a new API key and picks how long it works. */
const props: { flow: CreateApiKeyFlow; oncreated: () => void } = $props()
const ui = useAuthUI()
// The flow never changes for one screen, so reading it once is enough.
const flow = untrack(() => props.flow)
const live = useFlowState(flow)
const current = $derived(live.current)
const t = $derived(ui().t)
const lifetimes = $derived(
  KEY_LIFETIMES.map((days) => ({
    value: String(days),
    label: days === 0 ? t('labels.never') : t('labels.days', { count: days }),
  })),
)
function submit(): void {
  void flow.submit().then((done) => done && props.oncreated())
}
</script>

{#if current.step === 'created' && current.data}
  <ApiKeySecret secret={current.data.key} ondone={() => flow.dismiss()} />
{:else}
  <Form onsubmit={submit}>
    <Messages error={current.error} notice={null} />
    <Field
      label={t('labels.keyName')}
      name="api-key-name"
      autocomplete="off"
      maxlength={64}
      value={current.values.name}
      error={current.fieldErrors.name}
      onchange={(value) => flow.setField('name', value)}
    />
    <Select
      label={t('labels.expiresIn')}
      value={current.values.expiresInDays}
      options={lifetimes}
      onchange={(value) => flow.setField('expiresInDays', value)}
    />
    <Button busy={current.status === 'submitting'}>{t('actions.createKey')}</Button>
  </Form>
{/if}
