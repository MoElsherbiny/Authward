import { forgotPasswordFlow, resetPasswordFlow } from '@authward/ui-core'
import h from '@solidjs/h'
import { createMemo, type Element as SolidElement, untrack } from 'solid-js'
import { keyed, useAuthUI } from '../context'
import { Messages, NavLink, strengthFor } from '../messages'
import { Button, Card, Field, Form, PasswordField } from '../primitives'
import { useFlowState } from '../use-flow'

/** Settings for {@link ForgotPassword}. */
export interface ForgotPasswordProps {
  /** Your reset page, where the emailed link lands. Default: the provider's `callbackURL`. */
  readonly resetURL?: string | undefined
  /** The address to start with, such as `route.email`. */
  readonly email?: string | null | undefined
}

function ForgotPasswordScreen(props: ForgotPasswordProps): SolidElement {
  const ui = useAuthUI()
  const { client, callbackURL } = untrack(ui)
  const flow = forgotPasswordFlow(client, {
    callbackURL: props.resetURL ?? callbackURL,
    email: props.email,
  })
  const state = useFlowState(flow)
  const step = createMemo(() => state().step)
  const t = (key: string): string => ui().t(key)
  const back = (): unknown =>
    h(NavLink, { href: () => ui().links.signIn, label: () => t('actions.back') })
  return h(
    Card,
    { title: () => t(step() === 'sent' ? 'titles.checkEmail' : 'titles.forgotPassword'), step },
    () => {
      if (step() === 'sent')
        return [h(Messages, { error: null, notice: () => state().notice }), back()]
      return h(Form, { onSubmit: (_event: unknown) => void flow.submit() }, [
        h(Messages, { error: () => state().error, notice: null }),
        h(Field, {
          label: () => t('labels.email'),
          type: 'email',
          name: 'email',
          autoComplete: 'email',
          inputMode: 'email',
          value: () => state().values.email,
          onChange: (value: string) => flow.setField('email', value),
          error: () => state().fieldErrors.email,
        }),
        h(Button, { busy: () => state().status === 'submitting' }, () =>
          t('actions.resetPassword'),
        ),
        back(),
      ])
    },
  ) as unknown as SolidElement
}

/** Asks for a reset link. The confirmation never says whether the account exists. */
export const ForgotPassword: (props: ForgotPasswordProps) => SolidElement = keyed(
  ForgotPasswordScreen,
  (props, ui) => [props.resetURL ?? ui.callbackURL, props.email],
)

/** Settings for {@link ResetPassword}. */
export interface ResetPasswordProps {
  /** The token from the reset link, usually read from `?token=`. */
  readonly token: string | null | undefined
}

function ResetPasswordScreen(props: ResetPasswordProps): SolidElement {
  const ui = useAuthUI()
  const { client, minPasswordLength } = untrack(ui)
  const flow = resetPasswordFlow(client, { token: props.token, minPasswordLength })
  const state = useFlowState(flow)
  const step = createMemo(() => state().step)
  const t = (key: string): string => ui().t(key)
  return h(
    Card,
    {
      title: () => t(step() === 'invalid' ? 'titles.invalidLink' : 'titles.resetPassword'),
      subtitle: () => (step() === 'invalid' ? t('errors.linkExpired') : undefined),
      step,
    },
    () => {
      const now = step()
      if (now === 'invalid') {
        return h(NavLink, {
          href: () => ui().links.forgotPassword,
          label: () => t('actions.resetPassword'),
        })
      }
      if (now === 'done') {
        return [
          h(Messages, { error: null, notice: () => state().notice }),
          h(NavLink, { href: () => ui().links.signIn, label: () => t('actions.signIn') }),
        ]
      }
      return h(Form, { onSubmit: (_event: unknown) => void flow.submit() }, [
        h(Messages, { error: () => state().error, notice: null }),
        h(PasswordField, {
          label: () => t('labels.newPassword'),
          name: 'new-password',
          autoComplete: 'new-password',
          value: () => state().values.password,
          onChange: (value: string) => flow.setField('password', value),
          error: () => state().fieldErrors.password,
          errorValues: { min: minPasswordLength },
        }),
        strengthFor(() => state().values.password),
        h(PasswordField, {
          label: () => t('labels.confirmPassword'),
          name: 'confirm-password',
          autoComplete: 'new-password',
          value: () => state().values.confirmPassword,
          onChange: (value: string) => flow.setField('confirmPassword', value),
          error: () => state().fieldErrors.confirmPassword,
        }),
        h(Button, { busy: () => state().status === 'submitting' }, () => t('actions.setPassword')),
      ])
    },
  ) as unknown as SolidElement
}

/** Sets a new password from a reset link. */
export const ResetPassword: (props: ResetPasswordProps) => SolidElement = keyed(
  ResetPasswordScreen,
  (props, ui) => [props.token, ui.minPasswordLength],
)
