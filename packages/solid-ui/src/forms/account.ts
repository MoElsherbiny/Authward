import { changeEmailFlow, changePasswordFlow, profileFlow } from '@authward/ui-core'
import h from '@solidjs/h'
import { createMemo, createSignal, type Element as SolidElement, untrack } from 'solid-js'
import { keyed, useAuthUI } from '../context'
import { Messages, strengthFor } from '../messages'
import { Button, Card, Field, Form, PasswordField } from '../primitives'
import { useFlowState } from '../use-flow'

/** Settings for {@link ProfileSettings}. */
export interface ProfileSettingsProps {
  /** The signed-in user's current name and picture link. */
  readonly user: { readonly name?: string | null; readonly image?: string | null }
}

function ProfileSettingsScreen(props: ProfileSettingsProps): SolidElement {
  const ui = useAuthUI()
  const flow = profileFlow(untrack(ui).client, props.user)
  const state = useFlowState(flow)
  const t = (key: string): string => ui().t(key)
  return h(Card, { title: () => t('titles.profile'), step: 'profile' }, () =>
    h(Form, { onSubmit: (_event: unknown) => void flow.submit() }, [
      h(Messages, { error: () => state().error, notice: () => state().notice }),
      h(Field, {
        label: () => t('labels.name'),
        name: 'name',
        autoComplete: 'name',
        value: () => state().values.name,
        onChange: (value: string) => flow.setField('name', value),
        error: () => state().fieldErrors.name,
      }),
      h(Field, {
        label: () => t('labels.image'),
        name: 'image',
        autoComplete: 'photo',
        inputMode: 'text',
        value: () => state().values.image,
        onChange: (value: string) => flow.setField('image', value),
        error: () => state().fieldErrors.image,
      }),
      h(Button, { busy: () => state().status === 'submitting' }, () => t('actions.save')),
    ]),
  ) as unknown as SolidElement
}

/** Edits the user's name and picture link. Only `https` picture links are accepted. */
export const ProfileSettings: (props: ProfileSettingsProps) => SolidElement = keyed(
  ProfileSettingsScreen,
  (props) => [props.user.name, props.user.image],
)

function ChangePasswordScreen(): SolidElement {
  const ui = useAuthUI()
  const { client, minPasswordLength } = untrack(ui)
  const flow = changePasswordFlow(client, { minPasswordLength })
  const state = useFlowState(flow)
  const [revokeOthers, setRevokeOthers] = createSignal(true)
  const t = (key: string): string => ui().t(key)
  const submit = (): void => void flow.submit({ revokeOtherSessions: revokeOthers() })
  return h(Card, { title: () => t('titles.changePassword'), step: 'password' }, () =>
    h(Form, { onSubmit: (_event: unknown) => submit() }, [
      h(Messages, { error: () => state().error, notice: () => state().notice }),
      h(PasswordField, {
        label: () => t('labels.currentPassword'),
        name: 'current-password',
        autoComplete: 'current-password',
        value: () => state().values.currentPassword,
        onChange: (value: string) => flow.setField('currentPassword', value),
        error: () => state().fieldErrors.currentPassword,
      }),
      h(PasswordField, {
        label: () => t('labels.newPassword'),
        name: 'new-password',
        autoComplete: 'new-password',
        value: () => state().values.newPassword,
        onChange: (value: string) => flow.setField('newPassword', value),
        error: () => state().fieldErrors.newPassword,
        errorValues: { min: minPasswordLength },
      }),
      strengthFor(() => state().values.newPassword),
      h(PasswordField, {
        label: () => t('labels.confirmPassword'),
        name: 'confirm-password',
        autoComplete: 'new-password',
        value: () => state().values.confirmPassword,
        onChange: (value: string) => flow.setField('confirmPassword', value),
        error: () => state().fieldErrors.confirmPassword,
      }),
      h('label', { class: 'ag-check' }, [
        h('input', {
          type: 'checkbox',
          checked: () => revokeOthers(),
          // Mirrors the state into the attribute too, as React does, so the markup matches.
          defaultChecked: () => revokeOthers(),
          onChange: (event: Event) => setRevokeOthers((event.target as HTMLInputElement).checked),
        }),
        () => t('labels.revokeOthers'),
      ]),
      h(Button, { busy: () => state().status === 'submitting' }, () => t('actions.changePassword')),
    ]),
  ) as unknown as SolidElement
}

/** Changes the password. The current one is required, and every field is cleared after. */
export const ChangePassword: (props: Record<never, never>) => SolidElement = keyed(
  ChangePasswordScreen,
  (_props, ui) => [ui.minPasswordLength],
)

/** Settings for {@link ChangeEmail}. */
export interface ChangeEmailProps {
  /** Ask for the current password, when the server requires it. */
  readonly requirePassword?: boolean | undefined
  /** Where the confirmation link lands. Default: the provider's `callbackURL`. */
  readonly callbackURL?: string | undefined
}

function ChangeEmailScreen(props: ChangeEmailProps): SolidElement {
  const ui = useAuthUI()
  const { client, callbackURL } = untrack(ui)
  const flow = changeEmailFlow(client, {
    requirePassword: props.requirePassword,
    callbackURL: props.callbackURL ?? callbackURL,
  })
  const state = useFlowState(flow)
  const step = createMemo(() => state().step)
  const t = (key: string): string => ui().t(key)
  const sent = (): boolean => step() === 'sent'
  return h(
    Card,
    {
      title: () => t(sent() ? 'titles.checkEmail' : 'titles.changeEmail'),
      step: () => (sent() ? 'sent' : 'form'),
    },
    () =>
      sent()
        ? h(Messages, { error: null, notice: () => state().notice })
        : h(Form, { onSubmit: (_event: unknown) => void flow.submit() }, [
            h(Messages, { error: () => state().error, notice: null }),
            h(Field, {
              label: () => t('labels.newEmail'),
              type: 'email',
              name: 'email',
              autoComplete: 'email',
              inputMode: 'email',
              value: () => state().values.newEmail,
              onChange: (value: string) => flow.setField('newEmail', value),
              error: () => state().fieldErrors.newEmail,
            }),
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
            h(Button, { busy: () => state().status === 'submitting' }, () =>
              t('actions.changeEmail'),
            ),
          ]),
  ) as unknown as SolidElement
}

/**
 * Starts an email change. The confirmation reads the same whether or not the new
 * address is free, so the screen can't be used to find out who has an account.
 */
export const ChangeEmail: (props: ChangeEmailProps) => SolidElement = keyed(
  ChangeEmailScreen,
  (props, ui) => [props.requirePassword, props.callbackURL ?? ui.callbackURL],
)
