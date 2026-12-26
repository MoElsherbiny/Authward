import type { AuthContext, User } from '@authward/core'
import { type IdRow, rowsById } from '../shared/pages'
import { publicRow, rowsFor, type UserModel, userModels } from './models'
import type { ResolvedPrivacy, UserDataExport } from './types'

const MAX_ROWS = 50_000

type Rows = Map<string, Record<string, unknown>>

/** Adds the rows one field ties to the user. @returns whether some were left out */
async function addRows(
  context: AuthContext,
  entry: UserModel,
  user: User,
  rows: Rows,
): Promise<boolean> {
  const where = entry.mark.exported === false ? null : rowsFor(entry, user)
  if (!where) return false
  for await (const batch of rowsById<IdRow>(context.store, entry.model, where)) {
    for (const row of batch) rows.set(row.id, publicRow(context, entry.model, row, user))
    if (rows.size >= MAX_ROWS) return true
  }
  return false
}

/**
 * Collects everything stored about a user: the user row and the rows of every table that
 * identifies them, including sessions, linked accounts, consents, audit events and plugin
 * data. Password hashes, tokens, secrets and other hidden fields are left out, and so are the
 * ids and addresses of other people. Returns `null` for an unknown user.
 */
export async function exportUserData(
  context: AuthContext,
  settings: ResolvedPrivacy,
  userId: string,
): Promise<UserDataExport | null> {
  const user = await context.store.findOne<User & Record<string, unknown>>('user', [
    { field: 'id', value: userId },
  ])
  if (!user) return null
  const found = new Map<string, Rows>()
  const rowsOf = (model: string): Rows => {
    const rows = found.get(model) ?? new Map()
    found.set(model, rows)
    return rows
  }
  const truncated = new Set<string>()
  for (const entry of userModels(context, settings))
    if (await addRows(context, entry, user, rowsOf(entry.model))) truncated.add(entry.model)
  // Sessions kept outside the database are in no table.
  const sessions = rowsOf('session')
  for (const session of await context.sessions.listForUser(userId))
    sessions.set(session.id, publicRow(context, 'session', { ...session }, user))
  const records = [...found].filter(([, rows]) => rows.size > 0)
  return {
    exportedAt: context.now(),
    user: publicRow(context, 'user', user, user),
    records: Object.fromEntries(records.map(([model, rows]) => [model, [...rows.values()]])),
    truncated: [...truncated],
  }
}
