import { forgotPasswordFlow, resetPasswordFlow } from '@authward/ui-core'
import { type DefineSetupFnComponent, h } from 'vue'
import { defineScreen, useAuthUI } from '../context'
import { Messages, NavLink, StrengthMeter } from '../messages'
import { Button, Card, Field, Form, PasswordField } from '../primitives'
import { useFlowState } from '../use-flow'

/** Settings for {@link ForgotPassword}. */
export interface ForgotPasswordProps {
  /** Your reset page, where the emailed link lands. Default: the provider's `callbackURL`. */
  readonly resetURL?: string | undefined
  /** The address to start with, such as `route.email`. */
  readonly email?: string | null | undefined
}

/** Asks for a reset link. The confirmation never says whether the account exists. */
export const ForgotPassword: DefineSetupFnComponent<ForgotPasswordProps> =
  defineScreen<ForgotPasswordProps>(
    (props) => {
      const ui = useAuthUI()
      const flow = forgotPasswordFlow(ui.value.client, {
        callbackURL: props.resetURL ?? ui.value.callbackURL,
        email: props.email,
      })
      const state = useFlowState(flow)
      return () => {
        const { t, links } = ui.value
        const current = state.value
        if (current.step === 'sent') {
          return h(Card, { title: t('titles.checkEmail'), step: 'sent' }, () => [
            h(Messages, { error: null, notice: current.notice }),
            h(NavLink, { href: links.signIn, label: t('actions.back') }),
          ])
        }
        return h(Card, { title: t('titles.forgotPassword'), step: 'request' }, () =>
          h(Form, { onSubmit: () => void flow.submit() }, () => [
            h(Messages, { error: current.error, notice: null }),
            h(Field, {
              label: t('labels.email'),
              type: 'email',
              name: 'email',
              autoComplete: 'email',
              inputMode: 'email',
              value: current.values.email,
              onChange: (value: string) => flow.setField('email', value),
              error: current.fieldErrors.email,
            }),
            h(Button, { busy: current.status === 'submitting' }, () => t('actions.resetPassword')),
            h(NavLink, { href: links.signIn, label: t('actions.back') }),
          ]),
        )
      }
    },
    {
      name: 'ForgotPassword',
      props: ['resetURL', 'email'],
      settings: (props, ui) => [props.resetURL ?? ui.callbackURL, props.email],
    },
  )

/** Settings for {@link ResetPassword}. */
export interface ResetPasswordProps {
  /** The token from the reset link, usually read from `?token=`. */
  readonly token: string | null | undefined
}

/** Sets a new password from a reset link. */
export const ResetPassword: DefineSetupFnComponent<ResetPasswordProps> =
  defineScreen<ResetPasswordProps>(
    (props) => {
      const ui = useAuthUI()
      const { minPasswordLength } = ui.value
      const flow = resetPasswordFlow(ui.value.client, { token: props.token, minPasswordLength })
      const state = useFlowState(flow)
      return () => {
        const { t, links } = ui.value
        const current = state.value
        if (current.step === 'invalid') {
          const subtitle = t('errors.linkExpired')
          return h(Card, { title: t('titles.invalidLink'), subtitle, step: 'invalid' }, () =>
            h(NavLink, { href: links.forgotPassword, label: t('actions.resetPassword') }),
          )
        }
        if (current.step === 'done') {
          return h(Card, { title: t('titles.resetPassword'), step: 'done' }, () => [
            h(Messages, { error: null, notice: current.notice }),
            h(NavLink, { href: links.signIn, label: t('actions.signIn') }),
          ])
        }
        const strength = flow.strength()
        return h(Card, { title: t('titles.resetPassword'), step: 'form' }, () =>
          h(Form, { onSubmit: () => void flow.submit() }, () => [
            h(Messages, { error: current.error, notice: null }),
            h(PasswordField, {
              label: t('labels.newPassword'),
              name: 'new-password',
              autoComplete: 'new-password',
              value: current.values.password,
              onChange: (value: string) => flow.setField('password', value),
              error: current.fieldErrors.password,
              errorValues: { min: minPasswordLength },
            }),
            current.values.password
              ? h(StrengthMeter, { score: strength.score, label: strength.label })
              : null,
            h(PasswordField, {
              label: t('labels.confirmPassword'),
              name: 'confirm-password',
              autoComplete: 'new-password',
              value: current.values.confirmPassword,
              onChange: (value: string) => flow.setField('confirmPassword', value),
              error: current.fieldErrors.confirmPassword,
            }),
            h(Button, { busy: current.status === 'submitting' }, () => t('actions.setPassword')),
          ]),
        )
      }
    },
    {
      name: 'ResetPassword',
      props: ['token'],
      settings: ({ token }, ui) => [token, ui.minPasswordLength],
    },
  )
