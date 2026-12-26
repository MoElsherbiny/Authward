import { post, type UiClient } from '../client'
import { baseOf, createEngine } from '../flow'
import type { FlowBase } from '../types'
import { required } from '../validate'

/** Confirms a signed-in person with their password, when their last sign-in is too old. */
export interface ConfirmPasswordFlow extends FlowBase<'password', 'form' | 'done'> {
  readonly submit: () => Promise<boolean>
}

/** Creates the confirm-password flow. On `done`, call the gate's `confirmed`. */
export function confirmPasswordFlow(client: UiClient): ConfirmPasswordFlow {
  const engine = createEngine<'password', 'form' | 'done'>('form', { password: '' })
  const submit = (): Promise<boolean> =>
    engine.run({ rules: { password: [required] }, clearOnError: ['password'] }, async () => {
      const { password } = engine.get().values
      const result = await post(client, '/confirm-password', { password })
      return result.error ? { error: result.error } : { step: 'done', clear: ['password'] }
    })
  return { ...baseOf(engine), submit }
}
