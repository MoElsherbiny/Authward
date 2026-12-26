import type { ModelDefinition } from '@authward/core'

const organizationRef = {
  type: 'string',
  index: true,
  references: { model: 'organization', field: 'id', onDelete: 'cascade' },
} as const

/**
 * The SAML tables: connections, each with its `organizationId` so tenants never mix, and the
 * identity provider sessions that sessions here belong to, for single logout.
 */
export const samlSchema: Readonly<Record<string, Partial<ModelDefinition>>> = {
  samlConnection: {
    modelName: 'samlConnection',
    fields: {
      organizationId: organizationRef,
      providerId: { type: 'string', unique: true },
      name: { type: 'string' },
      idpEntityId: { type: 'string' },
      idpSsoUrl: { type: 'string' },
      idpSsoBinding: { type: 'string' },
      signRequests: { type: 'boolean' },
      idpSloUrl: { type: 'string', required: false },
      idpCertificates: { type: 'json' },
      spEntityId: { type: 'string', required: false },
      nameIdFormat: { type: 'string', required: false },
      attributeMapping: { type: 'json' },
      roleMapping: { type: 'json' },
      defaultRole: { type: 'string', required: false },
      allowIdpInitiated: { type: 'boolean' },
      idpInitiatedURL: { type: 'string', required: false },
      relayStateAsURL: { type: 'boolean' },
      wantResponseSigned: { type: 'boolean' },
      enabled: { type: 'boolean' },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date' },
    },
  },
  samlSession: {
    modelName: 'samlSession',
    fields: {
      sessionId: { type: 'string', unique: true },
      connectionId: {
        type: 'string',
        index: true,
        references: { model: 'samlConnection', field: 'id', onDelete: 'cascade' },
      },
      userId: {
        type: 'string',
        index: true,
        references: { model: 'user', field: 'id', onDelete: 'cascade' },
      },
      nameId: { type: 'string', index: true },
      nameIdFormat: { type: 'string', required: false },
      nameQualifier: { type: 'string', required: false },
      spNameQualifier: { type: 'string', required: false },
      sessionIndex: { type: 'string', required: false },
      expiresAt: { type: 'date', index: true },
      createdAt: { type: 'date' },
    },
    expires: 'expiresAt',
  },
}
