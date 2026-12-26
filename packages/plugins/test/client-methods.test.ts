import type { AnyEndpoint, AuthPlugin } from '@authward/core'
import { expect, it } from 'vitest'
import {
  admin,
  anonymous,
  apiKey,
  auditLog,
  deviceAuthorization,
  emailOtp,
  magicLink,
  multiSession,
  oneTimeToken,
  organization,
  phoneNumber,
  privacy,
  sso,
  ssoSetup,
  trustedDevices,
  twoFactor,
  webhooks,
} from '../src'
import * as clients from '../src/client'

const send = async (): Promise<void> => undefined
const plugins: readonly AuthPlugin[] = [
  admin(),
  anonymous(),
  apiKey(),
  auditLog(),
  deviceAuthorization({ clients: { cli: { name: 'CLI' } }, verificationURI: '/device' } as never),
  emailOtp({ sendOTP: send } as never),
  magicLink({ sendMagicLink: send } as never),
  multiSession(),
  oneTimeToken(),
  organization(),
  phoneNumber({ sendOTP: send } as never),
  privacy(),
  sso(),
  ssoSetup(),
  trustedDevices(),
  twoFactor({ sendOTP: send } as never),
  webhooks(),
]

/** True when a client may call the endpoint with no argument, so there is nothing to guess from. */
async function callableEmpty({ config }: AnyEndpoint): Promise<boolean> {
  if (!config.body) return true
  return !(await config.body['~standard'].validate(undefined)).issues
}

const mapped = Object.assign(
  {},
  ...Object.entries(clients)
    .filter(([name]) => name.endsWith('Client'))
    .map(([, make]) => (make as () => clients.AuthwardClientPlugin)().pathMethods),
) as Record<string, string>

/** Routes a browser client can call. The setup portal's own pages call its routes themselves. */
const forClients = ({ path, config }: AnyEndpoint): boolean =>
  !config.serverOnly && !path.includes(':') && !path.startsWith('/sso-setup/portal')

async function guessedWrong(endpoint: AnyEndpoint): Promise<boolean> {
  const { method } = endpoint.config
  if (method === 'GET' || mapped[endpoint.path] === method) return false
  return method !== 'POST' || callableEmpty(endpoint)
}

it('maps every plugin route whose method the client would guess wrong', async () => {
  const endpoints = plugins.flatMap(
    (plugin) => Object.values(plugin.endpoints ?? {}) as AnyEndpoint[],
  )
  const wrong: string[] = []
  for (const endpoint of endpoints.filter(forClients))
    if (await guessedWrong(endpoint)) wrong.push(`${endpoint.config.method} ${endpoint.path}`)
  expect(wrong).toEqual([])
})
