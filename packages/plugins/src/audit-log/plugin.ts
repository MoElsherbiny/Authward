import type { AuthContext, AuthPlugin } from '@authward/core'
import { type AuditLogEndpoints, auditLogEndpoints } from './endpoints'
import { resolveAuditLog } from './retention'
import { auditEventSchema } from './schema'
import type { AuditLogOptions } from './types'
import { type AuditWriter, createAuditWriter } from './writer'

/**
 * Keeps a tamper-evident, append-only record of security events: sign-ins, failures,
 * challenges, blocks, password and email changes, sessions ended, admin actions and more.
 * Each row is signed with a key derived from your secret and points to the row before it,
 * so `auth.api.verifyAuditLog()` can show that no row was changed or removed. Users can
 * read their own history; your server can search any user's and export it as JSON, CSV
 * or JSON lines.
 * @example
 * plugins: [auditLog({ retentionDays: 90, retention: { 'admin.*': 365 } })]
 */
export function auditLog(options: AuditLogOptions = {}): AuthPlugin<AuditLogEndpoints> {
  const settings = resolveAuditLog(options)
  const writers = new WeakMap<AuthContext['store'], AuditWriter>()
  const writerFor = (context: AuthContext): AuditWriter => {
    let writer = writers.get(context.store)
    if (!writer) {
      writer = createAuditWriter(context, settings)
      writers.set(context.store, writer)
    }
    return writer
  }
  return {
    id: 'audit-log',
    schema: auditEventSchema,
    keyed: [
      {
        model: 'auditEvent',
        field: 'hash',
        note: 'Rows signed before the rotation fail verifyAuditLog once the old secret is gone. Keep it until they pass their retention, or verify and archive them first.',
      },
      {
        model: 'auditHead',
        field: 'signature',
        note: 'A chain that no server wrote to since the rotation is reported as head-edited once the old secret is gone. Keep it as long as the rows it signed.',
      },
    ],
    endpoints: auditLogEndpoints,
    async onEvent(event, context) {
      if (!context) return
      await writerFor(context).write(event)
    },
  }
}
