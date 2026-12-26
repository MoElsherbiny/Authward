import { createAuth } from '@authward/core'
import { memoryAdapter } from '@authward/memory'
import { jwt } from '../../src'
import { BASE } from './harness'
import { type Auth, basic, call } from './oidc'

export const API = 'https://api.test/v1'
export const OTHER = 'https://api.test/other'

/** The provider and client credentials together, as an app with users and workers has them. */
export async function machineSetup() {
  const auth = createAuth({
    secret: 'k9X2mQ7vL4pR8sT1wY6zA3bC5dE0fG2hJ7nM',
    database: memoryAdapter(),
    baseURL: BASE,
    plugins: [
      jwt({
        clientCredentials: { scopes: ['read'], resources: [API, OTHER] },
        oidcProvider: { loginPage: '/sign-in', consentPage: '/consent', resources: [API] },
      }),
    ],
  })
  const worker = await auth.api.createOAuthClient({
    body: { name: 'Worker', scopes: ['read'], resources: [API] },
  })
  const creds = basic(worker.client.clientId, worker.clientSecret)
  const ask = (path: string, extra: Record<string, string> = {}, headers = {}) =>
    call(auth as unknown as Auth, path, {
      form: { grant_type: 'client_credentials', ...extra },
      headers: { ...creds, ...headers },
    })
  return { auth: auth as unknown as Auth, api: auth.api, worker, ask }
}
