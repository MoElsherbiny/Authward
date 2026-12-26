import { post, type UiClient } from '../client'
import { createList, type ListBase, listBaseOf } from '../list'
import type { RegisterPasskey } from '../passkey'

/** A passkey as the passkeys list shows it. */
export interface PasskeyItem {
  readonly id: string
  readonly name: string | null
  readonly deviceType: string
  readonly backedUp: boolean
  readonly createdAt?: string | Date | null
}

/** Lists, adds, renames and removes passkeys. */
export interface PasskeysFlow extends ListBase<PasskeyItem> {
  readonly add: (name?: string) => Promise<boolean>
  readonly rename: (id: string, name: string) => Promise<boolean>
  readonly remove: (id: string) => Promise<boolean>
}

const cleanName = (name: string | undefined): string | null => {
  const trimmed = (name ?? '').trim()
  return trimmed.length > 100 ? null : trimmed
}

const run = <T>(task: () => Promise<T>): Promise<T> => task()

/** Creates the passkeys flow. `register` runs the browser prompt, so this stays framework-free. */
export function passkeysFlow(
  client: UiClient,
  options: { readonly register?: RegisterPasskey | undefined } = {},
): PasskeysFlow {
  const engine = createList<PasskeyItem>(() =>
    client.$fetch<PasskeyItem[]>({ path: '/passkey/list-user-passkeys', method: 'GET' }),
  )
  const add = (name?: string): Promise<boolean> => {
    const cleaned = cleanName(name)
    if (cleaned === null || !options.register) {
      engine.fail(cleaned === null ? 'fields.nameTooLong' : 'errors.unavailable')
      return Promise.resolve(false)
    }
    const register = options.register
    const named = cleaned === '' ? {} : { name: cleaned }
    return engine.act('+', () => (client.$confirm ?? run)(() => register(named)), {
      notice: 'notices.passkeyAdded',
    })
  }
  const rename = (id: string, name: string): Promise<boolean> => {
    const cleaned = cleanName(name)
    if (!cleaned) {
      engine.fail(cleaned === null ? 'fields.nameTooLong' : 'fields.required')
      return Promise.resolve(false)
    }
    return engine.act(id, () => post(client, '/passkey/update-passkey', { id, name: cleaned }), {
      notice: 'notices.passkeyRenamed',
    })
  }
  const remove = (id: string): Promise<boolean> =>
    engine.act(id, () => post(client, '/passkey/delete-passkey', { id }), {
      notice: 'notices.passkeyRemoved',
    })
  return { ...listBaseOf(engine), add, rename, remove }
}
