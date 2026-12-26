import { type FlowOptions, post, sessionChanged, type UiClient, withCallback } from '../client'
import { baseOf, createEngine } from '../flow'
import { passwordStrength, type Strength } from '../strength'
import type { FlowBase } from '../types'
import { email, name, password, type Rule, required } from '../validate'

/** An optional picture link: https (or http) only, 2048 characters at most. */
export const imageUrl: Rule = (value) => {
  const trimmed = value.trim()
  if (trimmed === '') return null
  if (trimmed.length > 2048) return 'fields.invalidImage'
  try {
    const url = new URL(trimmed)
    const ok = (url.protocol === 'https:' || url.protocol === 'http:') && !url.username
    return ok && !url.password ? null : 'fields.invalidImage'
  } catch {
    return 'fields.invalidImage'
  }
}

/** The fields of the profile flow. */
export type ProfileField = 'name' | 'image'

/** Edits the signed-in user's name and picture. */
export interface ProfileFlow extends FlowBase<ProfileField, 'form'> {
  readonly submit: () => Promise<boolean>
}

/** Creates the profile flow, filled with the user's current name and picture. */
export function profileFlow(
  client: UiClient,
  user: { readonly name?: string | null; readonly image?: string | null },
): ProfileFlow {
  const engine = createEngine<ProfileField, 'form'>('form', {
    name: user.name ?? '',
    image: user.image ?? '',
  })
  const submit = (): Promise<boolean> =>
    engine.run({ rules: { name: [name], image: [imageUrl] } }, async () => {
      const { values } = engine.get()
      const image = values.image.trim()
      const result = await post(client, '/update-user', {
        name: values.name.trim(),
        image: image === '' ? null : image,
      })
      if (result.error) return { error: result.error }
      await sessionChanged(client)
      return { notice: 'notices.profileSaved' }
    })
  return { ...baseOf(engine), submit }
}

/** The fields of the change-password flow. */
export type ChangePasswordField = 'currentPassword' | 'newPassword' | 'confirmPassword'

/** Changes the password, optionally signing out every other device. */
export interface ChangePasswordFlow extends FlowBase<ChangePasswordField, 'form'> {
  readonly submit: (options?: { readonly revokeOtherSessions?: boolean }) => Promise<boolean>
  readonly strength: () => Strength
}

/** Creates the change-password flow. All three fields are emptied once it is sent. */
export function changePasswordFlow(
  client: UiClient,
  options: { readonly minPasswordLength?: number | undefined } = {},
): ChangePasswordFlow {
  const engine = createEngine<ChangePasswordField, 'form'>('form', {
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  })
  const all = ['currentPassword', 'newPassword', 'confirmPassword'] as const
  const matches: Rule = (value) =>
    value === engine.get().values.newPassword ? null : 'fields.passwordsDontMatch'
  const differs: Rule = (value) =>
    value !== '' && value === engine.get().values.currentPassword ? 'fields.samePassword' : null
  const submit: ChangePasswordFlow['submit'] = (choice = {}) =>
    engine.run(
      {
        rules: {
          currentPassword: [required],
          newPassword: [password(options.minPasswordLength ?? 15), differs],
          confirmPassword: [matches],
        },
        clearOnError: all,
      },
      async () => {
        const { values } = engine.get()
        const result = await post(client, '/change-password', {
          currentPassword: values.currentPassword,
          newPassword: values.newPassword,
          revokeOtherSessions: choice.revokeOtherSessions === true,
        })
        if (result.error) return { error: result.error }
        return { notice: 'notices.passwordChanged', clear: all }
      },
    )
  return {
    ...baseOf(engine),
    submit,
    strength: () => passwordStrength(engine.get().values.newPassword),
  }
}

/** The fields of the change-email flow. */
export type ChangeEmailField = 'newEmail' | 'password'
/** `form`, then `sent`. */
export type ChangeEmailStep = 'form' | 'sent'

/** Asks to move the account to a new email address. */
export interface ChangeEmailFlow extends FlowBase<ChangeEmailField, ChangeEmailStep> {
  readonly submit: () => Promise<boolean>
}

/**
 * Creates the change-email flow. The server answers the same way when the new address
 * already has an account, and so does `sent`, so the form can't be used to find accounts.
 * Set `requirePassword` when the server asks for the current password.
 */
export function changeEmailFlow(
  client: UiClient,
  options: FlowOptions & { readonly requirePassword?: boolean | undefined } = {},
): ChangeEmailFlow {
  const engine = createEngine<ChangeEmailField, ChangeEmailStep>('form', {
    newEmail: '',
    password: '',
  })
  const submit = (): Promise<boolean> =>
    engine.run(
      {
        rules: { newEmail: [email], ...(options.requirePassword ? { password: [required] } : {}) },
        clearOnError: ['password'],
      },
      async () => {
        const { values } = engine.get()
        const body = withCallback(
          {
            newEmail: values.newEmail.trim(),
            ...(values.password === '' ? {} : { password: values.password }),
          },
          options,
        )
        const result = await post(client, '/change-email', body)
        if (result.error) return { error: result.error }
        return { step: 'sent', notice: 'notices.emailChangeSent', clear: ['password'] }
      },
    )
  return { ...baseOf(engine), submit }
}
