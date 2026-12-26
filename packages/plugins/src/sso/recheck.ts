import { type EndpointContext, emitEvent, randomString } from '@authward/core'
import { eq } from '../shared/endpoint-types'
import { dohTxt, type ResolvedSso } from './settings'
import type { SsoDomain } from './types'

type Row = Record<string, unknown>

/** Domains are looked up again once a day at most, however often the job runs. */
const EVERY_MS = 86_400_000 - 3_600_000

/** The TXT record name checked for a domain. */
export const recordName = (domain: string): string => `_authward-verification.${domain}`
/** The TXT record value that proves a claim. */
export const recordValue = (token: string): string => `authward-verification=${token}`
/** The key of a claim that is not verified. It can't be a domain, so it never clashes with one. */
export const pendingKey = (): string => `pending:${randomString(32)}`

/** What one run of `recheckSsoDomains` found. */
export interface SsoDomainCheck {
  readonly checked: number
  /** Domains whose record is gone, still inside the grace period. */
  readonly failing: number
  /** Domains that stopped working because their record was gone for the whole grace period. */
  readonly suspended: number
  /** Domains whose lookup failed. They keep working and are tried again. */
  readonly unreachable: number
  /** True when more domains are due. Call it again. */
  readonly more: boolean
}

/** The TXT values published for a domain. Throws when DNS can't be reached. */
export function publishedRecords(
  ctx: EndpointContext,
  settings: ResolvedSso,
  domain: string,
): Promise<readonly string[]> {
  const lookup = settings.resolveTxt ?? ((name) => dohTxt(ctx.context.resolved.fetch, name))
  return lookup(recordName(domain))
}

/** Takes a domain back from an organization. Its SSO, SAML and SCIM stop for that domain. */
export async function suspendDomain(
  ctx: EndpointContext,
  row: SsoDomain,
  reason: 'record-missing' | 'transferred',
): Promise<void> {
  const { organizationId, domain } = row
  await ctx.context.store.update('ssoDomain', eq({ id: row.id }), {
    claimKey: pendingKey(),
    verifiedAt: null,
    failingSince: null,
  })
  await emitEvent(ctx, {
    type: 'sso.domain-suspended',
    userId: null,
    detail: { organizationId, domain, reason },
  })
}

type Outcome = 'ok' | 'failing' | 'suspended' | 'unreachable'

async function recheckOne(
  ctx: EndpointContext,
  settings: ResolvedSso,
  row: SsoDomain,
): Promise<Outcome> {
  const { store } = ctx.context
  const now = ctx.context.now()
  const save = (failingSince: Date | null) =>
    store.update('ssoDomain', eq({ id: row.id }), { lastCheckedAt: now, failingSince })
  let records: readonly string[]
  try {
    records = await publishedRecords(ctx, settings, row.domain)
  } catch (error) {
    // A DNS outage says nothing about who owns the domain.
    ctx.context.logger.warn('sso: a domain could not be checked', { domain: row.domain, error })
    await save(row.failingSince)
    return 'unreachable'
  }
  if (records.includes(recordValue(row.verificationToken))) {
    await save(null)
    return 'ok'
  }
  const since = row.failingSince ?? now
  if (now.getTime() - since.getTime() >= settings.domainGraceMs) {
    await suspendDomain(ctx, row, 'record-missing')
    return 'suspended'
  }
  await save(since)
  if (!row.failingSince)
    await emitEvent(ctx, {
      type: 'sso.domain-record-missing',
      userId: null,
      detail: {
        organizationId: row.organizationId,
        domain: row.domain,
        suspendedAfter: new Date(since.getTime() + settings.domainGraceMs).toISOString(),
      },
    })
  return 'failing'
}

/** Looks verified domains up again, the ones checked longest ago first. */
export async function recheckDomains(
  ctx: EndpointContext,
  settings: ResolvedSso,
  limit: number,
): Promise<SsoDomainCheck> {
  const due = new Date(ctx.context.now().getTime() - EVERY_MS)
  const rows = await ctx.context.store.findMany<SsoDomain & Row>('ssoDomain', {
    where: [
      { field: 'verifiedAt', value: new Date(0), operator: 'gt' },
      { field: 'lastCheckedAt', value: due, operator: 'lt' },
    ],
    sortBy: { field: 'lastCheckedAt', direction: 'asc' },
    limit: limit + 1,
  })
  const counts: Record<Outcome, number> = { ok: 0, failing: 0, suspended: 0, unreachable: 0 }
  const batch = rows.slice(0, limit)
  for (const row of batch) counts[await recheckOne(ctx, settings, row)]++
  const { failing, suspended, unreachable } = counts
  return { checked: batch.length, failing, suspended, unreachable, more: rows.length > limit }
}
