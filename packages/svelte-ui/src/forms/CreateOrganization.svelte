<!-- @component
Creates an organization. The address fills itself from the name until edited.
-->
<script lang="ts">
import { createOrganizationFlow, settingsKey } from '@authward/ui-core'
import Button from '../Button.svelte'
import Card from '../Card.svelte'
import { useAuthUI } from '../context.js'
import Field from '../Field.svelte'
import Form from '../Form.svelte'
import Messages from '../Messages.svelte'
import { remake, useFlowState } from '../use-flow.svelte.js'

/** Creates an organization. The address fills itself from the name until edited. */
const props: {
  /** Keep the open organization instead of opening the new one. */
  keepCurrentActive?: boolean | undefined
  /** Runs once the organization exists. */
  oncreated?: ((organization: { id: string; slug: string }) => void) | undefined
} = $props()
const ui = useAuthUI()
const key = $derived(settingsKey(props.keepCurrentActive))
const flow = $derived(
  remake(key, () => {
    const { keepCurrentActive } = props
    return createOrganizationFlow(ui().client, { keepCurrentActive })
  }),
)
const live = useFlowState(() => flow)
const current = $derived(live.current)
const t = $derived(ui().t)
function submit(): void {
  void flow.submit().then((done) => {
    const data = flow.get().data
    if (done && data) props.oncreated?.(data)
  })
}
</script>

{#if current.step === 'done'}
  <Card title={t('titles.createOrganization')} step="done">
    <div class={ui().cx('form')}>
      <Messages error={null} notice={current.notice} />
      <Button type="button" variant="secondary" onclick={() => flow.reset()}>{t('actions.createOrganization')}</Button>
    </div>
  </Card>
{:else}
  <Card title={t('titles.createOrganization')} step="form">
    <Form onsubmit={submit}>
      <Messages error={current.error} notice={null} />
      <Field
        label={t('labels.organizationName')}
        name="organization-name"
        autocomplete="organization"
        maxlength={255}
        value={current.values.name}
        error={current.fieldErrors.name}
        onchange={(value) => flow.setField('name', value)}
      />
      <Field
        label={t('labels.slug')}
        name="organization-slug"
        maxlength={48}
        hint={t('hints.slug')}
        value={current.values.slug}
        error={current.fieldErrors.slug}
        onchange={(value) => flow.setField('slug', value)}
      />
      <Button busy={current.status === 'submitting'}>{t('actions.createOrganization')}</Button>
    </Form>
  </Card>
{/if}
