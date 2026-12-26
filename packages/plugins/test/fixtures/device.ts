import { vi } from 'vitest'
import { admin } from '../../src/admin/plugin'
import { deviceAuthorization } from '../../src/device-authorization/plugin'
import { BASE, pluginAuth } from './harness'

export const GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
export const CLIENTS = { 'acme-cli': { name: 'Acme CLI' }, 'acme-tv': { name: 'Acme TV' } }
export type Auth = ReturnType<typeof setup>['auth']
export type Code = {
  device_code: string
  user_code: string
  verification_uri: string
  verification_uri_complete: string
  expires_in: number
  interval: number
}

export function setup(extra: Partial<Parameters<typeof deviceAuthorization>[0]> = {}) {
  return pluginAuth(
    [deviceAuthorization({ clients: CLIENTS, verificationURI: '/device', ...extra }), admin()],
    {
      session: { bearer: true },
    },
  )
}

export async function form(auth: Auth, path: string, fields: Record<string, string>) {
  const res = await auth.handler(
    new Request(`${BASE}/api/auth${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-real-ip': '10.0.0.9' },
      body: new URLSearchParams(fields).toString(),
    }),
  )
  return {
    status: res.status,
    headers: res.headers,
    data: (await res.json()) as Record<string, unknown>,
  }
}

export async function start(auth: Auth, clientId = 'acme-cli') {
  return (await form(auth, '/device/code', { client_id: clientId })).data as unknown as Code
}

export const poll = (auth: Auth, code: string, clientId = 'acme-cli') =>
  form(auth, '/device/token', { grant_type: GRANT, device_code: code, client_id: clientId })

export const later = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000)
