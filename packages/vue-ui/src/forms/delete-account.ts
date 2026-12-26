import { deleteAccountFlow } from '@authward/ui-core'
import { type DefineSetupFnComponent, h } from 'vue'
import { defineScreen, useAuthUI } from '../context'
import { Messages, NavLink } from '../messages'
import { Button, Card, Field, Form, PasswordField } from '../primitives'
import { useFlowState } from '../use-flow'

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
export const DeleteAccount: DefineSetupFnComponent<DeleteAccountProps> =
  defineScreen<DeleteAccountProps>(
    (props) => {
      const ui = useAuthUI()
      const flow = deleteAccountFlow(ui.value.client, {
        requirePassword: props.requirePassword,
        confirmWord: props.confirmWord,
        callbackURL: props.callbackURL ?? ui.value.callbackURL,
      })
      const state = useFlowState(flow)
      return () => {
        const { t, links } = ui.value
        const current = state.value
        const word = { word: flow.confirmWord }
        if (current.step === 'sent') {
          return h(Card, { title: t('titles.checkEmail'), step: 'sent' }, () =>
            h(Messages, { error: null, notice: current.notice }),
          )
        }
        if (current.step === 'deleted' || current.step === 'scheduled') {
          const gone = current.step === 'deleted'
          const card = {
            title: t(gone ? 'titles.accountDeleted' : 'titles.deletionScheduled'),
            subtitle: gone ? undefined : t('notices.deleteScheduled'),
            step: current.step,
          }
          return h(Card, card, () =>
            h(NavLink, { href: props.afterDeleteURL ?? links.signIn, label: t('actions.back') }),
          )
        }
        return h(
          Card,
          {
            title: t('titles.deleteAccount'),
            subtitle: t('hints.deleteAccount', word),
            step: 'form',
          },
          () =>
            h(Form, { onSubmit: () => void flow.submit() }, () => [
              h(Messages, { error: current.error, notice: null }),
              props.requirePassword
                ? h(PasswordField, {
                    label: t('labels.password'),
                    name: 'password',
                    autoComplete: 'current-password',
                    value: current.values.password,
                    onChange: (value: string) => flow.setField('password', value),
                    error: current.fieldErrors.password,
                  })
                : null,
              h(Field, {
                label: t('labels.confirmation'),
                name: 'confirmation',
                autoComplete: 'off',
                value: current.values.confirmation,
                onChange: (value: string) => flow.setField('confirmation', value),
                error: current.fieldErrors.confirmation,
                errorValues: word,
              }),
              h(Button, { variant: 'danger', busy: current.status === 'submitting' }, () =>
                t('actions.deleteAccount'),
              ),
            ]),
        )
      }
    },
    {
      name: 'DeleteAccount',
      props: ['requirePassword', 'confirmWord', 'callbackURL', 'afterDeleteURL'],
      settings: (props, ui) => [
        props.requirePassword,
        props.confirmWord,
        props.callbackURL ?? ui.callbackURL,
      ],
    },
  )
