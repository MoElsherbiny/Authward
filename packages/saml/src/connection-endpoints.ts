import {
  type AuthContext,
  cascadeDelete,
  checkCallbackURL,
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  emitEvent,
  isUniqueViolation,
} from '@authward/core'
import { organizationExists, ssoRoleRules } from '@authward/plugins'
import { certificateExpiry, normalizeCertificates } from './certificates'
import { samlError } from './errors'
import { type ParsedMetadata, parseIdpMetadata } from './metadata'
import { accountProviderId, connectionByProvider, connectionsOf, eq, findConnection } from './rows'
import {
  type ConnectionFields,
  createSamlBody,
  parseMetadataBody,
  samlIdBody,
  samlOrganizationQuery,
  updateSamlBody,
} from './schemas'
import type { ResolvedSaml } from './settings'
import type { SamlConnection } from './types'

/** A connection as the admin routes answer it, with when each certificate expires. */
export type SamlConnectionView = SamlConnection & {
  readonly certificatesExpireAt: readonly (Date | null)[]
}

/** The connection routes. Server only: call them from your admin screens. */
export type SamlConnectionEndpoints = {
  readonly createSamlConnection: Endpoint<
    '/saml/connections',
    'POST',
    typeof createSamlBody,
    undefined,
    SamlConnectionView,
    true
  >
  readonly updateSamlConnection: Endpoint<
    '/saml/connections/update',
    'POST',
    typeof updateSamlBody,
    undefined,
    SamlConnectionView,
    true
  >
  readonly listSamlConnections: Endpoint<
    '/saml/connections',
    'GET',
    undefined,
    typeof samlOrganizationQuery,
    SamlConnectionView[],
    true
  >
  readonly deleteSamlConnection: Endpoint<
    '/saml/connections/delete',
    'POST',
    typeof samlIdBody,
    undefined,
    { readonly status: boolean },
    true
  >
  readonly parseSamlMetadata: Endpoint<
    '/saml/connections/parse-metadata',
    'POST',
    typeof parseMetadataBody,
    undefined,
    ParsedMetadata,
    true
  >
}

type Row = Record<string, unknown>

function view(row: SamlConnection): SamlConnectionView {
  return { ...row, certificatesExpireAt: row.idpCertificates.map(certificateExpiry) }
}

function checkRoles(settings: ResolvedSaml, fields: ConnectionFields): void {
  const mapped = ssoRoleRules(fields.roleMapping ?? []).map(({ role }) => role)
  const roles = [...mapped, fields.defaultRole ?? null]
  for (const role of roles)
    if (role !== null && !settings.assignableRoles.has(role)) throw samlError('SAML_INVALID_ROLE')
}

/** The columns to write: what was given, with certificates checked and tidied. */
function columns(fields: ConnectionFields): Row {
  const out: Row = {}
  for (const [key, value] of Object.entries(fields)) if (value !== undefined) out[key] = value
  if (fields.roleMapping) out.roleMapping = ssoRoleRules(fields.roleMapping)
  if (fields.idpCertificates) out.idpCertificates = normalizeCertificates(fields.idpCertificates)
  return out
}

/** Refuses settings that could only fail later, at someone's sign-in. */
function checkFields(ctx: EndpointContext, settings: ResolvedSaml, fields: ConnectionFields): void {
  checkRoles(settings, fields)
  if (fields.signRequests && settings.signingKeys.length === 0)
    throw samlError('SAML_SIGNING_KEY_REQUIRED')
  if (fields.idpInitiatedURL) checkCallbackURL(ctx, fields.idpInitiatedURL)
}

/** Drops every account link to the connection. Users keep their other ways in. */
async function forgetAccounts(context: AuthContext, row: SamlConnection): Promise<void> {
  await context.store.deleteMany('account', eq({ providerId: accountProviderId(row.id) }))
}

function event(type: string, row: Pick<SamlConnection, 'organizationId' | 'providerId'>) {
  return {
    type,
    userId: null,
    detail: { organizationId: row.organizationId, providerId: row.providerId },
  }
}

/** Builds {@link SamlConnectionEndpoints}. */
export function samlConnectionEndpoints(settings: ResolvedSaml): SamlConnectionEndpoints {
  /** Server only: adds a SAML connection from identity provider metadata. */
  const createSamlConnection: SamlConnectionEndpoints['createSamlConnection'] = createEndpoint(
    '/saml/connections',
    { method: 'POST', body: createSamlBody, serverOnly: true },
    async (ctx) => {
      const { context, body } = ctx
      checkFields(ctx, settings, body)
      if (!(await organizationExists(context, body.organizationId)))
        throw samlError('SAML_NOT_FOUND')
      if (await connectionByProvider(context, body.providerId))
        throw samlError('SAML_PROVIDER_TAKEN')
      const existing = await connectionsOf(context, body.organizationId)
      if (existing.length >= settings.maximumConnections) throw samlError('SAML_LIMIT_REACHED')
      const created = await context.store
        .create<SamlConnection & Row>('samlConnection', {
          spEntityId: null,
          nameIdFormat: null,
          attributeMapping: {},
          roleMapping: [],
          idpSsoBinding: 'redirect',
          signRequests: false,
          idpSloUrl: null,
          idpInitiatedURL: null,
          relayStateAsURL: false,
          defaultRole: null,
          allowIdpInitiated: false,
          wantResponseSigned: false,
          enabled: true,
          ...columns(body),
        })
        .catch((error: unknown) => {
          throw isUniqueViolation(error) ? samlError('SAML_PROVIDER_TAKEN') : error
        })
      if (!created) throw samlError('SAML_NOT_FOUND')
      await emitEvent(ctx, event('saml.connection-created', created))
      return view(created)
    },
  )

  /** Server only: updates a SAML connection. */
  const updateSamlConnection: SamlConnectionEndpoints['updateSamlConnection'] = createEndpoint(
    '/saml/connections/update',
    { method: 'POST', body: updateSamlBody, serverOnly: true },
    async (ctx) => {
      const { context } = ctx
      const { id, ...fields } = ctx.body
      checkFields(ctx, settings, fields)
      const row = await findConnection(context, id)
      if (!row) throw samlError('SAML_NOT_FOUND')
      const values = columns(fields)
      const updated = await context.store.update<SamlConnection & Row>(
        'samlConnection',
        eq({ id }),
        values,
      )
      if (!updated) throw samlError('SAML_NOT_FOUND')
      // A new identity provider is a new namespace of user ids: old links must not carry over.
      const newIssuer = fields.idpEntityId !== undefined && fields.idpEntityId !== row.idpEntityId
      if (newIssuer) await forgetAccounts(context, row)
      await emitEvent(ctx, event('saml.connection-updated', row))
      return view(updated)
    },
  )

  /** Server only: lists SAML connections. */
  const listSamlConnections: SamlConnectionEndpoints['listSamlConnections'] = createEndpoint(
    '/saml/connections',
    { method: 'GET', query: samlOrganizationQuery, serverOnly: true },
    async (ctx) => (await connectionsOf(ctx.context, ctx.query.organizationId)).map(view),
  )

  /** Server only: deletes a SAML connection. */
  const deleteSamlConnection: SamlConnectionEndpoints['deleteSamlConnection'] = createEndpoint(
    '/saml/connections/delete',
    { method: 'POST', body: samlIdBody, serverOnly: true },
    async (ctx) => {
      const row = await findConnection(ctx.context, ctx.body.id)
      if (!row) return { status: false }
      const { store, schema } = ctx.context
      await cascadeDelete(store, schema, 'samlConnection', [row.id])
      await store.deleteMany('samlConnection', eq({ id: row.id }))
      await forgetAccounts(ctx.context, row)
      await emitEvent(ctx, event('saml.connection-deleted', row))
      return { status: true }
    },
  )

  /** Server only: reads identity provider metadata XML and returns the settings it holds. */
  const parseSamlMetadata: SamlConnectionEndpoints['parseSamlMetadata'] = createEndpoint(
    '/saml/connections/parse-metadata',
    { method: 'POST', body: parseMetadataBody, serverOnly: true },
    (ctx) => parseIdpMetadata(ctx.body.xml),
  )

  return {
    createSamlConnection,
    updateSamlConnection,
    listSamlConnections,
    deleteSamlConnection,
    parseSamlMetadata,
  }
}
