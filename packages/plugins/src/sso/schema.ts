import type { ModelDefinition } from '@authward/core'

const organizationRef = {
  type: 'string',
  index: true,
  references: { model: 'organization', field: 'id', onDelete: 'cascade' },
} as const

/** The SSO tables. Each row carries its `organizationId`, so tenants never mix. */
export const ssoSchema: Readonly<Record<string, Partial<ModelDefinition>>> = {
  ssoDomain: {
    modelName: 'ssoDomain',
    fields: {
      organizationId: organizationRef,
      domain: { type: 'string', index: true },
      verificationToken: { type: 'string' },
      // The domain while it is verified, else a random value, so one organization holds it.
      claimKey: { type: 'string', unique: true },
      verifiedAt: { type: 'date', required: false },
      lastCheckedAt: { type: 'date', required: false },
      failingSince: { type: 'date', required: false },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date' },
    },
    uniques: [['organizationId', 'domain']],
  },
  ssoSession: {
    modelName: 'ssoSession',
    fields: {
      sessionId: { type: 'string', unique: true },
      userId: {
        type: 'string',
        index: true,
        references: { model: 'user', field: 'id', onDelete: 'cascade' },
      },
      organizationId: organizationRef,
      expiresAt: { type: 'date', index: true },
      createdAt: { type: 'date' },
    },
    expires: 'expiresAt',
  },
  ssoConnection: {
    modelName: 'ssoConnection',
    fields: {
      organizationId: organizationRef,
      providerId: { type: 'string', unique: true },
      name: { type: 'string' },
      issuer: { type: 'string' },
      clientId: { type: 'string' },
      clientSecret: { type: 'string', required: false },
      scopes: { type: 'json' },
      tokenAuth: { type: 'string', required: false },
      trustUnverifiedEmail: { type: 'boolean' },
      groupsClaim: { type: 'string', required: false },
      roleMapping: { type: 'json' },
      defaultRole: { type: 'string', required: false },
      enabled: { type: 'boolean' },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date' },
    },
  },
}
