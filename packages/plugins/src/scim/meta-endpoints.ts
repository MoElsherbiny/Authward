import { createEndpoint, type Endpoint } from '@authward/core'
import { scimJson, scimRun, URN } from './protocol'
import { authenticate } from './tokens'

type Get<P extends string> = Endpoint<P, 'GET', undefined, undefined, Response>

/** The SCIM discovery routes (RFC 7644 section 4). */
export type ScimMetaEndpoints = {
  readonly scimServiceProviderConfig: Get<'/scim/v2/ServiceProviderConfig'>
  readonly scimResourceTypes: Get<'/scim/v2/ResourceTypes'>
  readonly scimSchemas: Get<'/scim/v2/Schemas'>
}

const SERVICE_PROVIDER_CONFIG = {
  schemas: [URN.config],
  documentationUri: 'https://authward.buildwithsherbo.com/docs/plugins/scim',
  patch: { supported: true },
  bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
  filter: { supported: true, maxResults: 100 },
  changePassword: { supported: false },
  sort: { supported: false },
  etag: { supported: false },
  authenticationSchemes: [
    {
      type: 'oauthbearertoken',
      name: 'Bearer token',
      description: 'A SCIM token made for one organization.',
      primary: true,
    },
  ],
} as const

const USER_RESOURCE_TYPE = {
  schemas: [URN.resourceType],
  id: 'User',
  name: 'User',
  endpoint: '/Users',
  schema: URN.user,
} as const

const GROUP_RESOURCE_TYPE = {
  schemas: [URN.resourceType],
  id: 'Group',
  name: 'Group',
  endpoint: '/Groups',
  schema: URN.group,
} as const

const attribute = (name: string, type: string, extra: Record<string, unknown> = {}) => ({
  name,
  type,
  multiValued: false,
  required: false,
  caseExact: false,
  mutability: 'readWrite',
  returned: 'default',
  uniqueness: 'none',
  ...extra,
})

const USER_SCHEMA = {
  schemas: [URN.schema],
  id: URN.user,
  name: 'User',
  attributes: [
    attribute('userName', 'string', { required: true, uniqueness: 'server' }),
    attribute('externalId', 'string', { caseExact: true }),
    attribute('displayName', 'string'),
    attribute('active', 'boolean'),
    attribute('emails', 'complex', { multiValued: true }),
  ],
} as const

const GROUP_SCHEMA = {
  schemas: [URN.schema],
  id: URN.group,
  name: 'Group',
  attributes: [
    attribute('displayName', 'string', { required: true, uniqueness: 'server' }),
    attribute('externalId', 'string', { caseExact: true }),
    attribute('members', 'complex', { multiValued: true }),
  ],
} as const

const list = (resources: readonly unknown[]) => ({
  schemas: [URN.list],
  totalResults: resources.length,
  startIndex: 1,
  itemsPerPage: resources.length,
  Resources: resources,
})

function discovery<P extends string>(path: P, body: unknown): Get<P> {
  return createEndpoint(path, { method: 'GET' }, (ctx) =>
    scimRun(ctx, async () => {
      await authenticate(ctx)
      return scimJson(body)
    }),
  )
}

/** The discovery routes. They need a token too, so nothing answers without one. */
export function scimMetaEndpoints(): ScimMetaEndpoints {
  return {
    scimServiceProviderConfig: discovery('/scim/v2/ServiceProviderConfig', SERVICE_PROVIDER_CONFIG),
    scimResourceTypes: discovery(
      '/scim/v2/ResourceTypes',
      list([USER_RESOURCE_TYPE, GROUP_RESOURCE_TYPE]),
    ),
    scimSchemas: discovery('/scim/v2/Schemas', list([USER_SCHEMA, GROUP_SCHEMA])),
  }
}
