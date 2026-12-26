/**
 * A third-party plugin written only from docs/guides/build-a-plugin.md, to prove the guide is
 * enough: one table, two endpoints and typed client methods.
 */
import {
  type AuthPlugin,
  createEndpoint,
  type ModelDefinition,
  requireSession,
} from '@authward/core'
import { z } from 'zod'

interface NoteRow {
  readonly id: string
  readonly userId: string
  readonly text: string
  readonly createdAt: Date
  readonly [key: string]: unknown
}

export const notesSchema: Readonly<Record<string, Partial<ModelDefinition>>> = {
  note: {
    modelName: 'note',
    fields: {
      userId: {
        type: 'string',
        index: true,
        references: { model: 'user', field: 'id', onDelete: 'cascade' },
      },
      text: { type: 'string' },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date' },
    },
  },
}

const addNote = createEndpoint(
  '/notes/add',
  { method: 'POST', body: z.object({ text: z.string().min(1).max(500) }) },
  async (ctx) => {
    const { user } = await requireSession(ctx)
    const note = await ctx.context.store.create<NoteRow>('note', {
      userId: user.id,
      text: ctx.body.text,
    })
    return { id: note?.id ?? null }
  },
)

const listNotes = createEndpoint('/notes/list', { method: 'GET' }, async (ctx) => {
  const { user } = await requireSession(ctx)
  const notes = await ctx.context.store.findMany<NoteRow>('note', {
    where: [{ field: 'userId', value: user.id }],
    sortBy: { field: 'createdAt', direction: 'desc' },
  })
  return { notes: notes.map(({ id, text }) => ({ id, text })) }
})

const notesEndpoints = { addNote, listNotes }

export function notes(): AuthPlugin<typeof notesEndpoints> {
  return {
    id: 'notes',
    schema: notesSchema,
    endpoints: notesEndpoints,
    rateLimit: [{ path: '/notes/*', window: 60, max: 30 }],
  }
}
