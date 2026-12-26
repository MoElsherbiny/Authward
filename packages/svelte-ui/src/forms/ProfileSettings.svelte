<!-- @component
Edits the user's name and picture link. Only `https` picture links are accepted.
-->
<script lang="ts">
import { profileFlow, settingsKey } from '@authward/ui-core'
import Button from '../Button.svelte'
import Card from '../Card.svelte'
import { useAuthUI } from '../context.js'
import Field from '../Field.svelte'
import Form from '../Form.svelte'
import Messages from '../Messages.svelte'
import { remake, useFlowState } from '../use-flow.svelte.js'

/** Edits the user's name and picture link. Only `https` picture links are accepted. */
const props: {
  /** The signed-in user's current name and picture link. */
  user: { name?: string | null; image?: string | null }
} = $props()
const ui = useAuthUI()
const key = $derived(settingsKey(props.user.name, props.user.image))
const flow = $derived(remake(key, () => profileFlow(ui().client, props.user)))
const live = useFlowState(() => flow)
const current = $derived(live.current)
const t = $derived(ui().t)
</script>

<Card title={t('titles.profile')} step="profile">
  <Form onsubmit={() => void flow.submit()}>
    <Messages error={current.error} notice={current.notice} />
    <Field
      label={t('labels.name')}
      name="name"
      autocomplete="name"
      value={current.values.name}
      onchange={(value) => flow.setField('name', value)}
      error={current.fieldErrors.name}
    />
    <Field
      label={t('labels.image')}
      name="image"
      autocomplete="photo"
      inputmode="text"
      value={current.values.image}
      onchange={(value) => flow.setField('image', value)}
      error={current.fieldErrors.image}
    />
    <Button busy={current.status === 'submitting'}>{t('actions.save')}</Button>
  </Form>
</Card>
