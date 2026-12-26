import { type FlowOptions, post, sessionChanged, type UiClient, withCallback } from '../client'
import { baseOf, createEngine } from '../flow'
import type { FlowBase } from '../types'
import { type Rule, required } from '../validate'

/** The fields of the delete-account flow. */
export type DeleteAccountField = 'password' | 'confirmation'
/**
 * `form`, then what the server did: `sent` when a link in an email must approve it first,
 * `scheduled` when it happens after a grace period, or `deleted`.
 */
export type DeleteAccountStep = 'form' | 'sent' | 'scheduled' | 'deleted'

/** Settings for {@link deleteAccountFlow}. */
export interface DeleteAccountOptions extends FlowOptions {
  /** The word people must type to confirm, shown on the screen. Defaults to `DELETE`. */
  readonly confirmWord?: string | undefined
  /** Ask for the current password. Leave off for accounts without one. */
  readonly requirePassword?: boolean | undefined
}

/** Deletes the signed-in account after a typed confirmation. */
export interface DeleteAccountFlow extends FlowBase<DeleteAccountField, DeleteAccountStep> {
  readonly confirmWord: string
  readonly submit: () => Promise<boolean>
}

/** Creates the delete-account flow. Nothing is sent until the confirmation word matches. */
export function deleteAccountFlow(
  client: UiClient,
  options: DeleteAccountOptions = {},
): DeleteAccountFlow {
  const confirmWord = options.confirmWord ?? 'DELETE'
  const engine = createEngine<DeleteAccountField, DeleteAccountStep>('form', {
    password: '',
    confirmation: '',
  })
  const typed: Rule = (value) => (value.trim() === confirmWord ? null : 'fields.confirmWord')
  const submit = (): Promise<boolean> =>
    engine.run(
      {
        rules: {
          confirmation: [typed],
          ...(options.requirePassword ? { password: [required] } : {}),
        },
        clearOnError: ['password'],
      },
      async () => {
        const { values } = engine.get()
        const body = withCallback(
          values.password === '' ? {} : { password: values.password },
          options,
        )
        const result = await post<{ outcome?: string }>(client, '/delete-user', body)
        if (result.error) return { error: result.error }
        const clear = ['password', 'confirmation'] as const
        const outcome = result.data?.outcome
        if (outcome === 'email-sent') return { step: 'sent', notice: 'notices.deleteSent', clear }
        await sessionChanged(client)
        return { step: outcome === 'scheduled' ? 'scheduled' : 'deleted', clear }
      },
    )
  return { ...baseOf(engine), confirmWord, submit }
}
