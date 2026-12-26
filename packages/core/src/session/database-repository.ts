import { AuthwardError } from '../domain/errors'
import type { Session } from '../domain/models'
import type { DataStore } from '../storage/data-store'
import { type NewSession, newSessionRow, type SessionRepository } from './repository'

/** Keeps sessions in the `session` model, so database hooks run on every change. */
export function databaseSessionRepository(store: DataStore): SessionRepository {
  const repository: SessionRepository = {
    async create(data: NewSession) {
      const session = await store.create<Session & Record<string, unknown>>(
        'session',
        newSessionRow(data),
      )
      if (!session) throw new AuthwardError('FORBIDDEN', { message: 'A hook stopped the session.' })
      return session
    },
    findByTokenHash: (tokenHash) =>
      store.findOne<Session & Record<string, unknown>>('session', [
        { field: 'tokenHash', value: tokenHash },
      ]),
    findById: (id) =>
      store.findOne<Session & Record<string, unknown>>('session', [{ field: 'id', value: id }]),
    listByUser: (userId) =>
      store.findMany<Session & Record<string, unknown>>('session', {
        where: [{ field: 'userId', value: userId }],
        sortBy: { field: 'createdAt', direction: 'desc' },
      }),
    extend: (session, expiresAt) =>
      store.update<Session & Record<string, unknown>>(
        'session',
        [{ field: 'id', value: session.id }],
        { expiresAt },
      ),
    update: (session, data) =>
      store.update<Session & Record<string, unknown>>(
        'session',
        [{ field: 'id', value: session.id }],
        { ...data },
      ),
    async delete(session) {
      await store.delete('session', [{ field: 'id', value: session.id }])
    },
    async deleteForUser(userId, keepId) {
      const sessions = (await repository.listByUser(userId)).filter((s) => s.id !== keepId)
      for (const session of sessions) await repository.delete(session)
      return sessions.length
    },
  }
  return repository
}
