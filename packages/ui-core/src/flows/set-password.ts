import { post, sessionChanged, type UiClient } from '../client'
import { baseOf, createEngine } from '../flow'
import { passwordStrength, type Strength } from '../strength'
import type { FlowBase } from '../types'
import { password, type Rule } from '../validate'

/** The fields of the set-password flow. */
export type SetPasswordField = 'newPassword' | 'confirmPassword'

/** Gives a user who signed up without a password their first one. */
export interface SetPasswordFlow extends FlowBase<SetPasswordField, 'form' | 'done'> {
  readonly submit: () => Promise<boolean>
  readonly strength: () => Strength
}

/** Creates the set-password flow. The server refuses it for users who already have one. */
export function setPasswordFlow(
  client: UiClient,
  options: { readonly minPasswordLength?: number | undefined } = {},
): SetPasswordFlow {
  const engine = createEngine<SetPasswordField, 'form' | 'done'>('form', {
    newPassword: '',
    confirmPassword: '',
  })
  const matches: Rule = (value) =>
    value === engine.get().values.newPassword ? null : 'fields.passwordsDontMatch'
  const submit = (): Promise<boolean> =>
    engine.run(
      {
        rules: {
          newPassword: [password(options.minPasswordLength ?? 15)],
          confirmPassword: [matches],
        },
      },
      async () => {
        const { newPassword } = engine.get().values
        const result = await post(client, '/set-password', { newPassword })
        if (result.error) return { error: result.error }
        await sessionChanged(client)
        const clear = ['newPassword', 'confirmPassword'] as const
        return { step: 'done', notice: 'notices.passwordSet', clear }
      },
    )
  return {
    ...baseOf(engine),
    submit,
    strength: () => passwordStrength(engine.get().values.newPassword),
  }
}
