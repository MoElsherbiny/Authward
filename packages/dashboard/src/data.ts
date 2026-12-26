import type { AuthContext, Where } from '@authward/core'
import { type Admin, allows } from './guard'

type Row = Record<string, unknown>

/** The overview numbers. `null` for a table this setup does not have. */
export interface Totals {
  readonly users: number | null
  readonly sessions: number | null
  readonly organizations: number | null
  readonly apiKeys: number | null
  readonly banned: number | null
}

/** The permission that counting a table needs. */
const COUNTED: Readonly<Record<string, string>> = {
  session: 'session:list',
  organization: 'organization:list',
  apiKey: 'api-key:list',
}

/** Rows per page in every list. */
export const PAGE = 25

/**
 * Reads for the views the admin plugin has no route for: every session, organization,
 * API key and audit event. Only the gate lets a request get here, and each read names the
 * fields it returns, so secrets such as key hashes and token hashes never leave the store.
 */
export class DashboardData {
  constructor(private readonly context: AuthContext) {}

  /** Whether a plugin's table is part of this setup, such as `apiKey`. */
  has(model: string): boolean {
    return Object.hasOwn(this.context.schema, model)
  }

  /** False when sessions live only in secondary storage: their table is always empty. */
  get listsSessions(): boolean {
    const { secondaryStorage, session } = this.context.resolved
    return !secondaryStorage || session.storeInDatabase
  }

  /**
   * The numbers on the overview. A table that is not set up, or that the role may not list,
   * counts as `null`.
   */
  async totals(admin: Admin): Promise<Totals> {
    const now = this.context.now()
    const tally = (model: string, where?: Where[]) =>
      this.has(model) && allows(admin, COUNTED[model] ?? 'user:list')
        ? this.context.store.count(model, where)
        : Promise.resolve(null)
    const [users, sessions, organizations, apiKeys, banned] = await Promise.all([
      tally('user'),
      this.listsSessions
        ? tally('session', [{ field: 'expiresAt', operator: 'gt', value: now }])
        : Promise.resolve(null),
      tally('organization'),
      tally('apiKey'),
      this.hasField('user', 'banned')
        ? tally('user', [{ field: 'banned', value: true }])
        : Promise.resolve(null),
    ])
    return { users, sessions, organizations, apiKeys, banned }
  }

  /** Sessions that have not expired, newest first, optionally filtered by admin visibility. */
  async sessions(
    offset: number,
    canViewUser?: (userId: string) => Promise<boolean>,
  ): Promise<Row[]> {
    const where: Where[] = [{ field: 'expiresAt', operator: 'gt', value: this.context.now() }]
    const fields = ['id', 'userId', 'ipAddress', 'userAgent', 'createdAt', 'expiresAt']
    if (!canViewUser) return this.list('session', fields, { where, offset })
    const visible: Row[] = []
    const batchSize = PAGE * 2
    const maxScanned = 2000
    let rawOffset = 0
    while (visible.length < offset + PAGE && rawOffset < maxScanned) {
      const batch = await this.list('session', fields, { where, offset: rawOffset }, batchSize)
      if (batch.length === 0) break
      for (const row of batch) {
        if (typeof row.userId === 'string' && (await canViewUser(row.userId))) visible.push(row)
      }
      if (batch.length < batchSize) break
      rawOffset += batch.length
    }
    return visible.slice(offset, offset + PAGE)
  }

  organizations(offset: number): Promise<Row[]> {
    return this.list('organization', ['id', 'name', 'slug', 'createdAt'], { offset })
  }

  apiKeys(offset: number): Promise<Row[]> {
    const fields = [
      'id',
      'userId',
      'name',
      'start',
      'enabled',
      'expiresAt',
      'lastUsedAt',
      'createdAt',
    ]
    return this.list('apiKey', fields, { offset })
  }

  /** Enterprise sign-in connections of one kind, without their secrets or certificates. */
  connections(model: 'ssoConnection' | 'samlConnection'): Promise<Row[]> {
    const issuer = model === 'ssoConnection' ? 'issuer' : 'idpEntityId'
    const fields = ['id', 'organizationId', 'name', issuer, 'enabled', 'updatedAt']
    return this.list(model, fields, { offset: 0 }, 200)
  }

  /** Webhook endpoints, without their secrets. */
  webhookEndpoints(): Promise<Row[]> {
    const fields = ['id', 'organizationId', 'url', 'events', 'enabled', 'disabledReason']
    return this.list('webhookEndpoint', fields, { offset: 0 }, 200)
  }

  /** Webhook deliveries, newest first, without what they carried. */
  webhookDeliveries(
    offset: number,
    filter: { endpointId?: string | undefined; status?: string | undefined },
  ): Promise<Row[]> {
    const where: Where[] = []
    if (filter.endpointId) where.push({ field: 'endpointId', value: filter.endpointId })
    if (filter.status) where.push({ field: 'status', value: filter.status })
    const fields = ['id', 'endpointId', 'eventType', 'status', 'attempts', 'lastStatus']
    return this.list('webhookDelivery', [...fields, 'lastError', 'createdAt'], { where, offset })
  }

  /** Names for a set of organization ids. */
  async organizationNames(ids: readonly unknown[]): Promise<Map<string, string>> {
    const wanted = [...new Set(ids.filter((id): id is string => typeof id === 'string'))]
    if (wanted.length === 0 || !this.has('organization')) return new Map()
    const rows = await this.context.store.findMany<Row>('organization', {
      where: [{ field: 'id', operator: 'in', value: wanted }],
    })
    return new Map(rows.map((row) => [String(row.id), String(row.name)]))
  }

  /** Audit events, newest first, optionally of one type or about one user. */
  auditEvents(
    offset: number,
    filter: { type?: string | undefined; userId?: string | undefined },
  ): Promise<Row[]> {
    const where: Where[] = []
    if (filter.type) where.push({ field: 'type', value: filter.type })
    if (filter.userId) where.push({ field: 'userId', value: filter.userId })
    const fields = ['id', 'type', 'userId', 'actorId', 'ipAddress', 'createdAt']
    return this.list('auditEvent', fields, { where, offset })
  }

  /** How many members each organization has. */
  async memberCounts(organizationIds: readonly string[]): Promise<Map<string, number>> {
    const counts = new Map<string, number>()
    if (!this.has('member')) return counts
    await Promise.all(
      organizationIds.map(async (id) => {
        counts.set(
          id,
          await this.context.store.count('member', [{ field: 'organizationId', value: id }]),
        )
      }),
    )
    return counts
  }

  /** Email addresses for a set of user ids, for showing owners and actors. */
  async emails(ids: readonly unknown[]): Promise<Map<string, string>> {
    const wanted = [...new Set(ids.filter((id): id is string => typeof id === 'string'))]
    if (wanted.length === 0) return new Map()
    const rows = await this.context.store.findMany<Row>('user', {
      where: [{ field: 'id', operator: 'in', value: wanted }],
      limit: wanted.length,
    })
    return new Map(rows.map((row) => [String(row.id), String(row.email)]))
  }

  private hasField(model: string, field: string): boolean {
    return Object.hasOwn(this.context.schema[model]?.fields ?? {}, field)
  }

  private async list(
    model: string,
    fields: readonly string[],
    args: { where?: Where[]; offset: number },
    limit: number = PAGE,
  ): Promise<Row[]> {
    if (!this.has(model)) return []
    const rows = await this.context.store.findMany<Row>(model, {
      ...(args.where && args.where.length > 0 ? { where: args.where } : {}),
      sortBy: { field: 'createdAt', direction: 'desc' },
      limit,
      offset: args.offset,
    })
    return rows.map((row) => Object.fromEntries(fields.map((field) => [field, row[field]])))
  }
}
