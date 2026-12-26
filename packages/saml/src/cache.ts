import { type AuthContext, hashToken, isAuthwardError } from '@authward/core'
import type { CacheItem, CacheProvider } from '@node-saml/node-saml'

/** How long a sign-in request may wait for its answer, in milliseconds. */
export const REQUEST_TTL_MS = 600_000

type Row = { readonly expiresAt: Date | string }

/**
 * Keeps request ids and seen assertion ids in the `verification` table, as hashes, so they
 * hold across server instances and restarts. Each connection has its own space, so an id
 * from one identity provider never answers for another. Taking a request id is one delete,
 * and remembering an assertion is one insert on a unique column, so of two copies of one
 * response sent at the same moment only one is accepted.
 */
export class StoreCacheProvider implements CacheProvider {
  private readonly requests: string
  private readonly assertions: string

  constructor(
    private readonly context: AuthContext,
    connectionId: string,
  ) {
    this.requests = `saml-request:${connectionId}`
    this.assertions = `saml-assertion:${connectionId}`
  }

  private async where(identifier: string, key: string) {
    return [
      { field: 'identifier', value: identifier },
      { field: 'valueHash', value: await hashToken(`${identifier}\n${key}`) },
    ]
  }

  /** When the request was made, as the library expects, or `null` if it is gone or expired. */
  private instant(row: Row | null): string | null {
    if (row === null) return null
    const expiresAt = new Date(row.expiresAt).getTime()
    if (expiresAt <= this.context.now().getTime()) return null
    return new Date(expiresAt - REQUEST_TTL_MS).toISOString()
  }

  async saveAsync(key: string, value: string): Promise<CacheItem | null> {
    const where = await this.where(this.requests, key)
    const now = this.context.now().getTime()
    try {
      await this.context.store.create('verification', {
        identifier: this.requests,
        valueHash: where[1]?.value,
        expiresAt: new Date(now + REQUEST_TTL_MS),
      })
    } catch (error) {
      // Reloading the page that posts a request makes the same request again.
      if (!isAuthwardError(error) || error.code !== 'CONFLICT') throw error
    }
    return { value, createdAt: now }
  }

  async getAsync(key: string): Promise<string | null> {
    const row = await this.context.store.findOne<Row>(
      'verification',
      await this.where(this.requests, key),
    )
    return this.instant(row)
  }

  async removeAsync(key: string | null): Promise<string | null> {
    if (key === null) return null
    return this.consumeAsync(key)
  }

  async consumeAsync(key: string): Promise<string | null> {
    const where = await this.where(this.requests, key)
    const row = await this.context.store.findOne<Row>('verification', where)
    const deleted = await this.context.store.deleteMany('verification', where)
    return deleted > 0 ? this.instant(row) : null
  }

  async saveIfAbsentAsync(key: string, _value: string, expiresAtMs: number): Promise<boolean> {
    const where = await this.where(this.assertions, key)
    try {
      await this.context.store.create('verification', {
        identifier: this.assertions,
        valueHash: where[1]?.value,
        expiresAt: new Date(expiresAtMs),
      })
      return true
    } catch (error) {
      if (isAuthwardError(error) && error.code === 'CONFLICT') return false
      throw error
    }
  }
}
