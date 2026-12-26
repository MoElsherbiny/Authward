<!-- @component
Starts an email change. The confirmation reads the same whether or not the new address is free, so the screen can't be used to find out who has an account.
-->
<script lang="ts">
import { changeEmailFlow, settingsKey } from '@authward/ui-core'
import Button from '../Button.svelte'
import Card from '../Card.svelte'
import { useAuthUI } from '../context.js'
import Field from '../Field.svelte'
import Form from '../Form.svelte'
import Messages from '../Messages.svelte'
import PasswordField from '../PasswordField.svelte'
import { remake, useFlowState } from '../use-flow.svelte.js'

/**
 * Starts an email change. The confirmation reads the same whether or not the new
 * address is free, so the screen can't be used to find out who has an account.
 */
const props: {
  /** Ask for the current password, when the server requires it. */
  requirePassword?: boolean | undefined
  /** Where the confirmation link lands. Default: the provider's `callbackURL`. */
  callbackURL?: string | undefined
} = $props()
const ui = useAuthUI()
const back = $derived(props.callbackURL ?? ui().callbackURL)
const key = $derived(settingsKey(props.requirePassword, back))
const flow = $derived(
  remake(key, () => {
    const { requirePassword } = props
    return changeEmailFlow(ui().client, { requirePassword, callbackURL: back })
  }),
)
const live = useFlowState(() => flow)
const current = $derived(live.current)
const t = $derived(ui().t)
</script>

{#if current.step === 'sent'}
  <Card title={t('titles.checkEmail')} step="sent">
    <Messages error={null} notice={current.notice} />
  </Card>
{:else}
  <Card title={t('titles.changeEmail')} step="form">
    <Form onsubmit={() => void flow.submit()}>
      <Messages error={current.error} notice={null} />
      <Field
        label={t('labels.newEmail')}
        type="email"
        name="email"
        autocomplete="email"
        inputmode="email"
        value={current.values.newEmail}
        onchange={(value) => flow.setField('newEmail', value)}
        error={current.fieldErrors.newEmail}
      />
      {#if props.requirePassword}
        <PasswordField
          label={t('labels.password')}
          name="password"
          autocomplete="current-password"
          value={current.values.password}
          onchange={(value) => flow.setField('password', value)}
          error={current.fieldErrors.password}
        />
      {/if}
      <Button busy={current.status === 'submitting'}>{t('actions.changeEmail')}</Button>
    </Form>
  </Card>
{/if}
