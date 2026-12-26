import { createEndpoint, emitEvent, isUniqueViolation, randomString } from '@authward/core'
import type { Get, Post, Status } from '../shared/endpoint-types'
import { ssoError } from './errors'
import {
  pendingKey,
  publishedRecords,
  recheckDomains,
  recordName,
  recordValue,
  type SsoDomainCheck,
  suspendDomain,
} from './recheck'
import { domainsOf, eq, organizationExists, verifiedOwner } from './rows'
import {
  type DomainBody,
  domainBody,
  type OrganizationQuery,
  organizationQuery,
  type RecheckDomainsBody,
  recheckDomainsBody,
} from './schemas'
import type { ResolvedSso } from './settings'
import type { SsoDnsRecord, SsoDomain } from './types'

/** A domain claim and the record that proves it. */
export interface SsoDomainClaim {
  readonly domain: SsoDomain
  readonly record: SsoDnsRecord
}

/** The domain routes. Server only: call them from your admin screens. */
export type SsoDomainEndpoints = {
  readonly createSsoDomain: Post<'/sso/domains', DomainBody, SsoDomainClaim, true>
  readonly verifySsoDomain: Post<'/sso/domains/verify', DomainBody, SsoDomain, true>
  readonly listSsoDomains: Get<'/sso/domains', OrganizationQuery, SsoDomainClaim[], true>
  readonly recheckSsoDomains: Post<'/sso/domains/recheck', RecheckDomainsBody, SsoDomainCheck, true>
  readonly deleteSsoDomain: Post<'/sso/domains/delete', DomainBody, Status, true>
}

/** A domain and the TXT record that proves it. */
export const claimOf = (domain: SsoDomain): SsoDomainClaim => ({
  domain,
  record: {
    type: 'TXT',
    name: recordName(domain.domain),
    value: recordValue(domain.verificationToken),
  },
})

/** Builds {@link SsoDomainEndpoints}. */
export function ssoDomainEndpoints(settings: ResolvedSso): SsoDomainEndpoints {
  /** Server only: adds an email domain and returns the DNS record that proves ownership. */
  const createSsoDomain: SsoDomainEndpoints['createSsoDomain'] = createEndpoint(
    '/sso/domains',
    { method: 'POST', body: domainBody, serverOnly: true },
    async (ctx): Promise<SsoDomainClaim> => {
      const { context } = ctx
      const { organizationId, domain } = ctx.body
      if (!(await organizationExists(context, organizationId))) throw ssoError('SSO_NOT_FOUND')
      const mine = await domainsOf(context, organizationId)
      const existing = mine.find((row) => row.domain === domain)
      if (existing) return claimOf(existing)
      if (mine.length >= settings.maximumDomains) throw ssoError('SSO_LIMIT_REACHED')
      const created = await context.store.create<SsoDomain & Record<string, unknown>>('ssoDomain', {
        organizationId,
        domain,
        verificationToken: randomString(32),
        claimKey: pendingKey(),
        verifiedAt: null,
        lastCheckedAt: null,
        failingSince: null,
      })
      if (!created) throw ssoError('SSO_NOT_FOUND')
      return claimOf(created)
    },
  )

  /** Server only: checks the domain's DNS record and marks it verified. */
  const verifySsoDomain: SsoDomainEndpoints['verifySsoDomain'] = createEndpoint(
    '/sso/domains/verify',
    { method: 'POST', body: domainBody, serverOnly: true },
    async (ctx): Promise<SsoDomain> => {
      const { context } = ctx
      const { organizationId, domain } = ctx.body
      const row = (await domainsOf(context, organizationId)).find((item) => item.domain === domain)
      if (!row) throw ssoError('SSO_NOT_FOUND')
      if (row.verifiedAt) return row
      const records = await publishedRecords(ctx, settings, domain)
      if (!records.includes(recordValue(row.verificationToken)))
        throw ssoError('SSO_DOMAIN_NOT_VERIFIED')
      const owner = await verifiedOwner(context, domain)
      // Whoever publishes the record now owns the domain, unless the holder still proves it too.
      if (owner && records.includes(recordValue(owner.verificationToken)))
        throw ssoError('SSO_DOMAIN_TAKEN')
      if (owner) await suspendDomain(ctx, owner, 'transferred')
      const now = context.now()
      const changes = { claimKey: domain, verifiedAt: now, lastCheckedAt: now, failingSince: null }
      const updated = await context.store
        .update<SsoDomain & Record<string, unknown>>('ssoDomain', eq({ id: row.id }), changes)
        .catch((error: unknown) => {
          throw isUniqueViolation(error) ? ssoError('SSO_DOMAIN_TAKEN') : error
        })
      if (!updated) throw ssoError('SSO_NOT_FOUND')
      await emitEvent(ctx, {
        type: 'sso.domain-verified',
        userId: null,
        detail: { organizationId, domain },
      })
      return updated
    },
  )

  /**
   * Server only: looks the TXT records of verified domains up again. Run it daily. A domain
   * whose record stays away for `domainGracePeriod` days stops working until it is proved again.
   */
  const recheckSsoDomains: SsoDomainEndpoints['recheckSsoDomains'] = createEndpoint(
    '/sso/domains/recheck',
    { method: 'POST', body: recheckDomainsBody, serverOnly: true },
    (ctx) => recheckDomains(ctx, settings, ctx.body.limit ?? 100),
  )

  /** Server only: lists an organization's email domains and their verification state. */
  const listSsoDomains: SsoDomainEndpoints['listSsoDomains'] = createEndpoint(
    '/sso/domains',
    { method: 'GET', query: organizationQuery, serverOnly: true },
    async (ctx): Promise<SsoDomainClaim[]> =>
      (await domainsOf(ctx.context, ctx.query.organizationId)).map(claimOf),
  )

  /** Server only: removes an email domain. */
  const deleteSsoDomain: SsoDomainEndpoints['deleteSsoDomain'] = createEndpoint(
    '/sso/domains/delete',
    { method: 'POST', body: domainBody, serverOnly: true },
    async (ctx): Promise<Status> => {
      const { organizationId, domain } = ctx.body
      const removed = await ctx.context.store.deleteMany(
        'ssoDomain',
        eq({ organizationId, domain }),
      )
      if (removed > 0)
        await emitEvent(ctx, {
          type: 'sso.domain-removed',
          userId: null,
          detail: { organizationId, domain },
        })
      return { status: removed > 0 }
    },
  )

  return { createSsoDomain, verifySsoDomain, recheckSsoDomains, listSsoDomains, deleteSsoDomain }
}
