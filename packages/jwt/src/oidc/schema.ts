import type { ModelDefinition } from '@authward/core'

const userRef = { model: 'user', field: 'id', onDelete: 'cascade' } as const

/**
 * The provider's tables. Client secrets, codes, consent requests and refresh tokens are
 * stored only as hashes, so a database leak gives nobody a working credential.
 */
export const oidcSchema: Readonly<Record<string, Partial<ModelDefinition>>> = {
  oidcClient: {
    modelName: 'oidcClient',
    indexes: [['origin', 'expiresAt']],
    fields: {
      clientId: { type: 'string', unique: true },
      name: { type: 'string' },
      secretHash: { type: 'string', required: false, returned: false },
      previousSecretHash: { type: 'string', required: false, returned: false },
      previousSecretExpiresAt: { type: 'date', required: false },
      jwks: { type: 'json', required: false },
      redirectURIs: { type: 'json' },
      postLogoutRedirectURIs: { type: 'json', required: false },
      backchannelLogoutURI: { type: 'string', required: false },
      idTokenAlgorithm: { type: 'string', required: false },
      scopes: { type: 'json' },
      introspects: { type: 'json', required: false },
      skipConsent: { type: 'boolean', defaultValue: false },
      origin: { type: 'string' },
      disabled: { type: 'boolean', defaultValue: false },
      // Self-registered clients only. Not `expires`: removing one must also end its grants.
      expiresAt: { type: 'date', required: false },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date' },
    },
  },
  // Copies of Client ID Metadata Documents, kept as long as their cache headers allow.
  oidcClientDocument: {
    modelName: 'oidcClientDocument',
    expires: 'expiresAt',
    indexes: [['expiresAt']],
    fields: {
      clientId: { type: 'string', unique: true },
      name: { type: 'string' },
      redirectURIs: { type: 'json' },
      scopes: { type: 'json' },
      jwks: { type: 'json', required: false },
      expiresAt: { type: 'date' },
      createdAt: { type: 'date' },
    },
  },
  oidcAuthorization: {
    modelName: 'oidcAuthorization',
    expires: 'purgeAt',
    indexes: [['purgeAt']],
    fields: {
      tokenHash: { type: 'string', unique: true, returned: false },
      kind: { type: 'string' },
      status: { type: 'string', defaultValue: 'pending' },
      grantId: { type: 'string', index: true },
      clientId: { type: 'string', index: true },
      userId: { type: 'string', references: userRef, index: true },
      sessionId: { type: 'string' },
      redirectURI: { type: 'string' },
      scopes: { type: 'json' },
      codeChallenge: { type: 'string' },
      resource: { type: 'string', required: false },
      nonce: { type: 'string', required: false },
      state: { type: 'string', required: false },
      dpopKey: { type: 'string', required: false },
      authTime: { type: 'date' },
      expiresAt: { type: 'date' },
      // Later than expiresAt, so a replayed code is still recognised for a while.
      purgeAt: { type: 'date' },
      createdAt: { type: 'date' },
    },
  },
  // One row per sign-in to an app. Refreshing replaces the token hash in place, so two uses of
  // one refresh token can't both win, and ending the row ends every token of the sign-in.
  oidcGrant: {
    modelName: 'oidcGrant',
    expires: 'expiresAt',
    indexes: [['expiresAt'], ['userId', 'clientId']],
    fields: {
      grantId: { type: 'string', unique: true },
      handleHash: { type: 'string', unique: true, returned: false },
      tokenHash: { type: 'string', required: false, returned: false },
      clientId: { type: 'string', index: true },
      userId: { type: 'string', references: userRef },
      sessionId: { type: 'string' },
      scopes: { type: 'json' },
      resource: { type: 'string', required: false },
      dpopKey: { type: 'string', required: false },
      authTime: { type: 'date' },
      status: { type: 'string', defaultValue: 'active' },
      refreshExpiresAt: { type: 'date', required: false },
      loggedOutAt: { type: 'date', required: false },
      expiresAt: { type: 'date' },
      createdAt: { type: 'date' },
    },
  },
  oidcConsent: {
    modelName: 'oidcConsent',
    uniques: [['userId', 'clientId', 'resource']],
    fields: {
      userId: { type: 'string', references: userRef, index: true },
      clientId: { type: 'string', index: true },
      // The API the user agreed to, or '' for none: NULLs would not clash in a unique key.
      resource: { type: 'string', defaultValue: '' },
      scopes: { type: 'json' },
      // Counts changes, so two tabs that agree at once can't undo each other.
      revision: { type: 'number', defaultValue: 0 },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date' },
    },
  },
  oidcPushedRequest: {
    modelName: 'oidcPushedRequest',
    expires: 'expiresAt',
    indexes: [['expiresAt']],
    fields: {
      uriHash: { type: 'string', unique: true, returned: false },
      clientId: { type: 'string' },
      params: { type: 'json' },
      expiresAt: { type: 'date' },
      createdAt: { type: 'date' },
    },
  },
  // How each session was signed in to, for the `amr` and `acr` claims.
  oidcSignIn: {
    modelName: 'oidcSignIn',
    expires: 'expiresAt',
    indexes: [['expiresAt']],
    fields: {
      sessionId: { type: 'string', unique: true },
      userId: { type: 'string', references: userRef, index: true },
      methods: { type: 'json' },
      multiFactor: { type: 'boolean', defaultValue: false },
      expiresAt: { type: 'date' },
      createdAt: { type: 'date' },
    },
  },
}

/** Table names. */
export const CLIENTS = 'oidcClient'
export const CLIENT_DOCUMENTS = 'oidcClientDocument'
export const AUTHORIZATIONS = 'oidcAuthorization'
export const GRANTS = 'oidcGrant'
export const CONSENTS = 'oidcConsent'
export const PUSHED_REQUESTS = 'oidcPushedRequest'
export const SIGN_INS = 'oidcSignIn'
