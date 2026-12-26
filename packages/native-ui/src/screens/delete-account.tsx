import { deleteAccountFlow } from '@authward/ui-core'
import type { ReactNode } from 'react'
import { View } from 'react-native'
import { useAuthUI } from '../context'
import { NavLink } from '../controls'
import { Button, Card, Field, Messages, useStyles } from '../primitives'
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
  const { client, t, links, ...ui } = useAuthUI()
  const s = useStyles()
  const { requirePassword, confirmWord, callbackURL = ui.callbackURL } = props
  const flow = useFlowInstance(
    () => deleteAccountFlow(client, { requirePassword, confirmWord, callbackURL }),
    requirePassword,
    confirmWord,
    callbackURL,
  )
  const state = useFlowState(flow)
  const word = { word: flow.confirmWord }
  const submit = (): void => void flow.submit()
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
      <View style={s.form}>
        <Messages error={state.error} notice={null} />
        {props.requirePassword ? (
          <Field
            label={t('labels.password')}
            kind="current-password"
            value={state.values.password}
            onChange={(value) => flow.setField('password', value)}
            error={state.fieldErrors.password}
          />
        ) : null}
        <Field
          label={t('labels.confirmation')}
          kind="text"
          value={state.values.confirmation}
          onChange={(value) => flow.setField('confirmation', value)}
          error={state.fieldErrors.confirmation}
          errorValues={word}
          onSubmit={submit}
        />
        <Button variant="danger" busy={state.status === 'submitting'} onPress={submit}>
          {t('actions.deleteAccount')}
        </Button>
      </View>
    </Card>
  )
}
