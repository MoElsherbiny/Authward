import { deleteAccountFlow } from '@authward/ui-core'
import type { ReactNode } from 'react'
import { useAuthUI } from '../context'
import { Button, Card, Field, Form, Messages, NavLink, PasswordField } from '../primitives'
import { useFlowInstance, useFlowState } from '../use-flow'

/** Settings for {@link DeleteAccount}. */
export interface DeleteAccountProps {
  /** Ask for the current password. Leave off for accounts that sign in without one. */
  readonly requirePassword?: boolean | undefined
  /** The word people type to confirm. Default: `DELETE`. */
  readonly confirmWord?: string | undefined
  /** Where the approval link lands. Default: the provider's `callbackURL`. */
  readonly callbackURL?: string | undefined
  /** Where to send people after the account is gone. Default: the sign-in link. */
  readonly afterDeleteURL?: string | undefined
}

/** Deletes the account after the person types a confirmation word (and their password, if set). */
export function DeleteAccount(props: DeleteAccountProps): ReactNode {
  const { client, t, links, callbackURL } = useAuthUI()
  const { requirePassword, confirmWord } = props
  const back = props.callbackURL ?? callbackURL
  const flow = useFlowInstance(
    () => deleteAccountFlow(client, { requirePassword, confirmWord, callbackURL: back }),
    requirePassword,
    confirmWord,
    back,
  )
  const state = useFlowState(flow)
  const word = { word: flow.confirmWord }
  if (state.step === 'sent') {
    return (
      <Card title={t('titles.checkEmail')} step="sent">
        <Messages error={null} notice={state.notice} />
      </Card>
    )
  }
  if (state.step === 'deleted' || state.step === 'scheduled') {
    const gone = state.step === 'deleted'
    return (
      <Card
        title={t(gone ? 'titles.accountDeleted' : 'titles.deletionScheduled')}
        subtitle={gone ? undefined : t('notices.deleteScheduled')}
        step={state.step}
      >
        <NavLink href={props.afterDeleteURL ?? links.signIn} label={t('actions.back')} />
      </Card>
    )
  }
  return (
    <Card title={t('titles.deleteAccount')} subtitle={t('hints.deleteAccount', word)} step="form">
      <Form onSubmit={() => void flow.submit()}>
        <Messages error={state.error} notice={null} />
        {props.requirePassword ? (
          <PasswordField
            label={t('labels.password')}
            name="password"
            autoComplete="current-password"
            value={state.values.password}
            onChange={(value) => flow.setField('password', value)}
            error={state.fieldErrors.password}
          />
        ) : null}
        <Field
          label={t('labels.confirmation')}
          name="confirmation"
          autoComplete="off"
          value={state.values.confirmation}
          onChange={(value) => flow.setField('confirmation', value)}
          error={state.fieldErrors.confirmation}
          errorValues={word}
        />
        <Button variant="danger" busy={state.status === 'submitting'}>
          {t('actions.deleteAccount')}
        </Button>
      </Form>
    </Card>
  )
}
