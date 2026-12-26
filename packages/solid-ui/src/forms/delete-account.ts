import { deleteAccountFlow } from '@authward/ui-core'
import h from '@solidjs/h'
import { createMemo, type Element as SolidElement, untrack } from 'solid-js'
import { keyed, useAuthUI } from '../context'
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

const TITLES: Readonly<Record<string, string>> = {
  sent: 'titles.checkEmail',
  deleted: 'titles.accountDeleted',
  scheduled: 'titles.deletionScheduled',
}

function DeleteAccountScreen(props: DeleteAccountProps): SolidElement {
  const ui = useAuthUI()
  const { client, callbackURL } = untrack(ui)
  const flow = deleteAccountFlow(client, {
    requirePassword: props.requirePassword,
    confirmWord: props.confirmWord,
    callbackURL: props.callbackURL ?? callbackURL,
  })
  const state = useFlowState(flow)
  const step = createMemo(() => state().step)
  const subtitle = (): string | undefined => {
    if (step() === 'form') return t('hints.deleteAccount', word)
    return step() === 'scheduled' ? t('notices.deleteScheduled') : undefined
  }
  const word = { word: flow.confirmWord }
  const t = (key: string, values?: Readonly<Record<string, string>>): string => ui().t(key, values)
  const form = (): unknown =>
    h(Form, { onSubmit: (_event: unknown) => void flow.submit() }, [
      h(Messages, { error: () => state().error, notice: null }),
      props.requirePassword
        ? h(PasswordField, {
            label: () => t('labels.password'),
            name: 'password',
            autoComplete: 'current-password',
            value: () => state().values.password,
            onChange: (value: string) => flow.setField('password', value),
            error: () => state().fieldErrors.password,
          })
        : null,
      h(Field, {
        label: () => t('labels.confirmation'),
        name: 'confirmation',
        autoComplete: 'off',
        value: () => state().values.confirmation,
        onChange: (value: string) => flow.setField('confirmation', value),
        error: () => state().fieldErrors.confirmation,
        errorValues: word,
      }),
      h(Button, { variant: 'danger', busy: () => state().status === 'submitting' }, () =>
        t('actions.deleteAccount'),
      ),
    ])
  return h(
    Card,
    {
      title: () => t(TITLES[step()] ?? 'titles.deleteAccount'),
      subtitle,
      step,
    },
    () => {
      const now = step()
      if (now === 'sent') return h(Messages, { error: null, notice: () => state().notice })
      if (now === 'deleted' || now === 'scheduled') {
        return h(NavLink, {
          href: () => props.afterDeleteURL ?? ui().links.signIn,
          label: () => t('actions.back'),
        })
      }
      return form()
    },
  ) as unknown as SolidElement
}

/** Deletes the account after the person types a confirmation word (and their password, if set). */
export const DeleteAccount: (props: DeleteAccountProps) => SolidElement = keyed(
  DeleteAccountScreen,
  (props, ui) => [props.requirePassword, props.confirmWord, props.callbackURL ?? ui.callbackURL],
)
