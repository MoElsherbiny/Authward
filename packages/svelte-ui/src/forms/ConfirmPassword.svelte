<script lang="ts">
import { confirmPasswordFlow } from '@authward/ui-core'
import Button from '../Button.svelte'
import Card from '../Card.svelte'
import { useAuthUI } from '../context.js'
import Form from '../Form.svelte'
import Messages from '../Messages.svelte'
import NavLink from '../NavLink.svelte'
import PasswordField from '../PasswordField.svelte'
import { useDone, useFlowState } from '../use-flow.svelte.js'

/** Asks for the password again, with a link to sign in some other way. */
const props: { onconfirmed: () => void; oncancel: () => void } = $props()
const ui = useAuthUI()
const flow = confirmPasswordFlow(ui().client)
const live = useFlowState(flow)
const current = $derived(live.current)
const t = $derived(ui().t)
const links = $derived(ui().links)
useDone(
  () => current.step,
  () => props.onconfirmed(),
)
</script>

<Card title={t('titles.stepUp')} subtitle={t('hints.confirmPassword')} step="confirm-password">
  <Form onsubmit={() => void flow.submit()}>
    <Messages error={current.error} notice={null} />
    <PasswordField
      label={t('labels.password')}
      name="password"
      autocomplete="current-password"
      autofocus
      value={current.values.password}
      onchange={(value) => flow.setField('password', value)}
      error={current.fieldErrors.password}
    />
    <Button busy={current.status === 'submitting'}>{t('actions.confirm')}</Button>
    <NavLink href={links.reauthenticate ?? links.signIn} label={t('actions.signIn')} />
    <Button type="button" variant="secondary" onclick={props.oncancel}>{t('actions.cancel')}</Button>
  </Form>
</Card>
