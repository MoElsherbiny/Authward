<!-- @component
Asks for a reset link. The confirmation never says whether the account exists.
-->
<script lang="ts">
import { forgotPasswordFlow, settingsKey } from '@authward/ui-core'
import Button from '../Button.svelte'
import Card from '../Card.svelte'
import { useAuthUI } from '../context.js'
import Field from '../Field.svelte'
import Form from '../Form.svelte'
import Messages from '../Messages.svelte'
import NavLink from '../NavLink.svelte'
import { remake, useFlowState } from '../use-flow.svelte.js'

/** Asks for a reset link. The confirmation never says whether the account exists. */
const props: {
  /** Your reset page, where the emailed link lands. Default: the provider's `callbackURL`. */
  resetURL?: string | undefined
  /** The address to start with, such as `route.email`. */
  email?: string | null | undefined
} = $props()
const ui = useAuthUI()
const back = $derived(props.resetURL ?? ui().callbackURL)
const key = $derived(settingsKey(back, props.email))
const flow = $derived(
  remake(key, () => forgotPasswordFlow(ui().client, { callbackURL: back, email: props.email })),
)
const live = useFlowState(() => flow)
const current = $derived(live.current)
const t = $derived(ui().t)
const links = $derived(ui().links)
</script>

{#if current.step === 'sent'}
  <Card title={t('titles.checkEmail')} step="sent">
    <Messages error={null} notice={current.notice} />
    <NavLink href={links.signIn} label={t('actions.back')} />
  </Card>
{:else}
  <Card title={t('titles.forgotPassword')} step="request">
    <Form onsubmit={() => void flow.submit()}>
      <Messages error={current.error} notice={null} />
      <Field
        label={t('labels.email')}
        type="email"
        name="email"
        autocomplete="email"
        inputmode="email"
        value={current.values.email}
        onchange={(value) => flow.setField('email', value)}
        error={current.fieldErrors.email}
      />
      <Button busy={current.status === 'submitting'}>{t('actions.resetPassword')}</Button>
      <NavLink href={links.signIn} label={t('actions.back')} />
    </Form>
  </Card>
{/if}
