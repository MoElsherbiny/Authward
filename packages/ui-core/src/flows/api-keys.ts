import { post, type UiClient } from '../client'
import { baseOf, createEngine } from '../flow'
import { createList, type ListBase, listBaseOf } from '../list'
import type { FlowBase } from '../types'
import { type Rule, required } from '../validate'

/** An API key as the list shows it. The secret itself is never listed. */
export interface ApiKeyItem {
  readonly id: string
  readonly name: string
  /** The first characters, to tell keys apart. */
  readonly start: string
  readonly enabled: boolean
  readonly expiresAt: Date | null
  readonly lastUsedAt: Date | null
}

/** The choices for how long a new key works, in days. `0` means it never expires. */
export const KEY_LIFETIMES: readonly number[] = [7, 30, 90, 365, 0]

interface RawKey {
  readonly id: string
  readonly name: string
  readonly start: string
  readonly enabled: boolean
  readonly expiresAt: string | Date | null
  readonly lastUsedAt: string | Date | null
}

const date = (value: string | Date | null): Date | null => {
  if (value === null) return null
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

const toItem = (row: RawKey): ApiKeyItem => ({
  id: row.id,
  name: row.name,
  start: row.start,
  enabled: row.enabled,
  expiresAt: date(row.expiresAt),
  lastUsedAt: date(row.lastUsedAt),
})

/** Lists, turns off and on, renames, rotates and deletes the user's API keys. */
export interface ApiKeysFlow extends ListBase<ApiKeyItem> {
  readonly setEnabled: (keyId: string, enabled: boolean) => Promise<boolean>
  readonly remove: (keyId: string) => Promise<boolean>
  /**
   * Replaces a key with a new secret. The old one stops working. The new secret is
   * returned once for the view to show, and is never kept in the flow's state.
   */
  readonly rotate: (keyId: string) => Promise<string | null>
}

/** Creates the API keys flow. */
export function apiKeysFlow(client: UiClient): ApiKeysFlow {
  const engine = createList<ApiKeyItem>(async () => {
    const result = await client.$fetch<{ apiKeys: RawKey[] }>({
      path: '/api-key/list',
      method: 'GET',
    })
    if (result.error) return result
    return { data: (result.data?.apiKeys ?? []).map(toItem), error: null }
  })
  const setEnabled = (keyId: string, enabled: boolean): Promise<boolean> =>
    engine.act(keyId, () => post(client, '/api-key/update', { keyId, enabled }), {
      notice: enabled ? 'notices.keyEnabled' : 'notices.keyDisabled',
    })
  const remove = (keyId: string): Promise<boolean> =>
    engine.act(keyId, () => post(client, '/api-key/delete', { keyId }), {
      notice: 'notices.keyDeleted',
    })
  const rotate = async (keyId: string): Promise<string | null> => {
    let secret: string | null = null
    await engine.act(
      keyId,
      async () => {
        const result = await post<{ key?: string }>(client, '/api-key/rotate', { keyId })
        secret = typeof result.data?.key === 'string' ? result.data.key : null
        return result
      },
      { notice: 'notices.keyRotated' },
    )
    return secret
  }
  return { ...listBaseOf(engine), setEnabled, remove, rotate }
}

/** The fields of the create-key form. `expiresInDays` is one of {@link KEY_LIFETIMES}. */
export type CreateApiKeyField = 'name' | 'expiresInDays'

/** The new secret, shown once on the `created` step and dropped by `dismiss`. */
export interface CreatedKeyData {
  readonly key: string
}

/** Creates an API key and shows its secret once. */
export interface CreateApiKeyFlow
  extends FlowBase<CreateApiKeyField, 'form' | 'created', CreatedKeyData> {
  readonly submit: () => Promise<boolean>
  /** Forgets the secret and goes back to the form. */
  readonly dismiss: () => void
}

const keyName: Rule = (value) => (value.trim().length > 64 ? 'fields.nameTooLong' : null)
const lifetime: Rule = (value) =>
  KEY_LIFETIMES.includes(Number(value)) && /^\d+$/.test(value) ? null : 'fields.invalid'

/** Creates the create-key flow. */
export function createApiKeyFlow(client: UiClient): CreateApiKeyFlow {
  const engine = createEngine<CreateApiKeyField, 'form' | 'created', CreatedKeyData>('form', {
    name: '',
    expiresInDays: '30',
  })
  const submit = (): Promise<boolean> =>
    engine.run({ rules: { name: [required, keyName], expiresInDays: [lifetime] } }, async () => {
      const { values } = engine.get()
      const days = Number(values.expiresInDays)
      const result = await post<{ key?: string }>(client, '/api-key/create', {
        name: values.name.trim(),
        expiresIn: days === 0 ? null : days * 86_400,
      })
      if (result.error) return { error: result.error }
      const key = typeof result.data?.key === 'string' ? result.data.key : null
      if (!key) return { error: { code: 'UNEXPECTED', status: 0, message: '' } }
      return { step: 'created', data: { key }, clear: ['name'] }
    })
  const dismiss = (): void => {
    engine.goTo('form', null)
  }
  return { ...baseOf(engine), submit, dismiss }
}
