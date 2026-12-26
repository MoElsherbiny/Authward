import { changeEmailFlow, changePasswordFlow, profileFlow } from '@authward/ui-core'
import { type DefineSetupFnComponent, h, ref } from 'vue'
import { defineScreen, useAuthUI } from '../context'
import { Messages, StrengthMeter } from '../messages'
import { Button, Card, Field, Form, PasswordField } from '../primitives'
import { useFlowState } from '../use-flow'

/** Settings for {@link ProfileSettings}. */
export interface ProfileSettingsProps {
  /** The signed-in user's current name and picture link. */
  readonly user: { readonly name?: string | null; readonly image?: string | null }
}

/** Edits the user's name and picture link. Only `https` picture links are accepted. */
export const ProfileSettings: DefineSetupFnComponent<ProfileSettingsProps> =
  defineScreen<ProfileSettingsProps>(
    (props) => {
      const ui = useAuthUI()
      const flow = profileFlow(ui.value.client, props.user)
      const state = useFlowState(flow)
      return () => {
        const { t } = ui.value
        const current = state.value
        return h(Card, { title: t('titles.profile'), step: 'profile' }, () =>
          h(Form, { onSubmit: () => void flow.submit() }, () => [
            h(Messages, { error: current.error, notice: current.notice }),
            h(Field, {
              label: t('labels.name'),
              name: 'name',
              autoComplete: 'name',
              value: current.values.name,
              onChange: (value: string) => flow.setField('name', value),
              error: current.fieldErrors.name,
            }),
            h(Field, {
              label: t('labels.image'),
              name: 'image',
              autoComplete: 'photo',
              inputMode: 'text',
              value: current.values.image,
              onChange: (value: string) => flow.setField('image', value),
              error: current.fieldErrors.image,
            }),
            h(Button, { busy: current.status === 'submitting' }, () => t('actions.save')),
          ]),
        )
      }
    },
    { name: 'ProfileSettings', props: ['user'], settings: ({ user }) => [user.name, user.image] },
  )

/** Changes the password. The current one is required, and every field is cleared after. */
export const ChangePassword: DefineSetupFnComponent<Record<never, never>> = defineScreen<
  Record<never, never>
>(
  () => {
    const ui = useAuthUI()
    const { client, minPasswordLength } = ui.value
    const flow = changePasswordFlow(client, { minPasswordLength })
    const state = useFlowState(flow)
    const revokeOthers = ref(true)
    return () => {
      const { t } = ui.value
      const current = state.value
      const strength = flow.strength()
      const submit = (): void => void flow.submit({ revokeOtherSessions: revokeOthers.value })
      return h(Card, { title: t('titles.changePassword'), step: 'password' }, () =>
        h(Form, { onSubmit: submit }, () => [
          h(Messages, { error: current.error, notice: current.notice }),
          h(PasswordField, {
            label: t('labels.currentPassword'),
            name: 'current-password',
            autoComplete: 'current-password',
            value: current.values.currentPassword,
            onChange: (value: string) => flow.setField('currentPassword', value),
            error: current.fieldErrors.currentPassword,
          }),
          h(PasswordField, {
            label: t('labels.newPassword'),
            name: 'new-password',
            autoComplete: 'new-password',
            value: current.values.newPassword,
            onChange: (value: string) => flow.setField('newPassword', value),
            error: current.fieldErrors.newPassword,
            errorValues: { min: minPasswordLength },
          }),
          current.values.newPassword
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
          h('label', { class: 'ag-check' }, [
            h('input', {
              type: 'checkbox',
              checked: revokeOthers.value,
              onChange: (event: Event) => {
                revokeOthers.value = (event.target as HTMLInputElement).checked
              },
            }),
            t('labels.revokeOthers'),
          ]),
          h(Button, { busy: current.status === 'submitting' }, () => t('actions.changePassword')),
        ]),
      )
    }
  },
  { name: 'ChangePassword', settings: (_props, ui) => [ui.minPasswordLength] },
)

/** Settings for {@link ChangeEmail}. */
export interface ChangeEmailProps {
  /** Ask for the current password, when the server requires it. */
  readonly requirePassword?: boolean | undefined
  /** Where the confirmation link lands. Default: the provider's `callbackURL`. */
  readonly callbackURL?: string | undefined
}

/**
 * Starts an email change. The confirmation reads the same whether or not the new
 * address is free, so the screen can't be used to find out who has an account.
 */
export const ChangeEmail: DefineSetupFnComponent<ChangeEmailProps> = defineScreen<ChangeEmailProps>(
  (props) => {
    const ui = useAuthUI()
    const flow = changeEmailFlow(ui.value.client, {
      requirePassword: props.requirePassword,
      callbackURL: props.callbackURL ?? ui.value.callbackURL,
    })
    const state = useFlowState(flow)
    return () => {
      const { t } = ui.value
      const current = state.value
      if (current.step === 'sent') {
        return h(Card, { title: t('titles.checkEmail'), step: 'sent' }, () =>
          h(Messages, { error: null, notice: current.notice }),
        )
      }
      return h(Card, { title: t('titles.changeEmail'), step: 'form' }, () =>
        h(Form, { onSubmit: () => void flow.submit() }, () => [
          h(Messages, { error: current.error, notice: null }),
          h(Field, {
            label: t('labels.newEmail'),
            type: 'email',
            name: 'email',
            autoComplete: 'email',
            inputMode: 'email',
            value: current.values.newEmail,
            onChange: (value: string) => flow.setField('newEmail', value),
            error: current.fieldErrors.newEmail,
          }),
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
          h(Button, { busy: current.status === 'submitting' }, () => t('actions.changeEmail')),
        ]),
      )
    }
  },
  {
    name: 'ChangeEmail',
    props: ['requirePassword', 'callbackURL'],
    settings: (props, ui) => [props.requirePassword, props.callbackURL ?? ui.callbackURL],
  },
)
