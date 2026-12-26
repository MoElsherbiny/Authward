<!-- @component
Deletes the account after the person types a confirmation word (and their password, if set).
-->
<script lang="ts">
import { deleteAccountFlow, settingsKey } from '@authward/ui-core'
import Button from '../Button.svelte'
import Card from '../Card.svelte'
import { useAuthUI } from '../context.js'
import Field from '../Field.svelte'
import Form from '../Form.svelte'
import Messages from '../Messages.svelte'
import NavLink from '../NavLink.svelte'
import PasswordField from '../PasswordField.svelte'
import { remake, useFlowState } from '../use-flow.svelte.js'

/** Deletes the account after the person types a confirmation word (and their password, if set). */
const props: {
  /** Ask for the current password. Leave off for accounts that sign in without one. */
  requirePassword?: boolean | undefined
  /** The word people type to confirm. Default: `DELETE`. */
  confirmWord?: string | undefined
  /** Where the approval link lands. Default: the provider's `callbackURL`. */
  callbackURL?: string | undefined
  /** Where to send people after the account is gone. Default: the sign-in link. */
  afterDeleteURL?: string | undefined
} = $props()
const ui = useAuthUI()
const back = $derived(props.callbackURL ?? ui().callbackURL)
const key = $derived(settingsKey(props.requirePassword, props.confirmWord, back))
const flow = $derived(
  remake(key, () => {
    const { requirePassword, confirmWord } = props
    return deleteAccountFlow(ui().client, { requirePassword, confirmWord, callbackURL: back })
  }),
)
const live = useFlowState(() => flow)
const current = $derived(live.current)
const t = $derived(ui().t)
const gone = $derived(current.step === 'deleted')
const word = $derived({ word: flow.confirmWord })
</script>

{#if current.step === 'sent'}
  <Card title={t('titles.checkEmail')} step="sent">
    <Messages error={null} notice={current.notice} />
  </Card>
{:else if current.step === 'deleted' || current.step === 'scheduled'}
  <Card
    title={t(gone ? 'titles.accountDeleted' : 'titles.deletionScheduled')}
    subtitle={gone ? undefined : t('notices.deleteScheduled')}
    step={current.step}
  >
    <NavLink href={props.afterDeleteURL ?? ui().links.signIn} label={t('actions.back')} />
  </Card>
{:else}
  <Card title={t('titles.deleteAccount')} subtitle={t('hints.deleteAccount', word)} step="form">
    <Form onsubmit={() => void flow.submit()}>
      <Messages error={current.error} notice={null} />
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
      <Field
        label={t('labels.confirmation')}
        name="confirmation"
        autocomplete="off"
        value={current.values.confirmation}
        onchange={(value) => flow.setField('confirmation', value)}
        error={current.fieldErrors.confirmation}
        errorValues={word}
      />
      <Button variant="danger" busy={current.status === 'submitting'}>{t('actions.deleteAccount')}</Button>
    </Form>
  </Card>
{/if}
