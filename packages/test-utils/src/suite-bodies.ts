import { expect, it } from 'vitest'
import type { Client } from './suite-client'

type WithApp = (run: (api: Client) => Promise<void>) => Promise<void>

const TEXT = 'naïve ✓ a+b&c=d'

/**
 * Checks that bodies reach Authward unchanged in every format it reads: JSON, forms (Apple
 * sign-in, SAML, OAuth tokens) and SCIM, with every method SCIM uses.
 */
export function bodyTests(withApp: WithApp): void {
  it.each([
    ['application/json', JSON.stringify({ text: TEXT, list: ['1', '2'] })],
    ['application/scim+json', JSON.stringify({ text: TEXT, list: ['1', '2'] })],
    [
      'application/x-www-form-urlencoded',
      new URLSearchParams([
        ['text', TEXT],
        ['list', '1'],
        ['list', '2'],
      ]).toString(),
    ],
  ])('keeps a %s body and its content type', (type, body) =>
    withApp(async (api) => {
      const response = await api.send('/suite/echo', 'POST', type, body)

      expect(response.status).toBe(200)
      const echo = await response.json()
      expect(echo.contentType).toContain(type)
      expect(echo.body).toEqual({ text: TEXT, list: ['1', '2'] })
    }),
  )

  it.each(['PUT', 'PATCH', 'DELETE'])('routes %s with its body', (method) =>
    withApp(async (api) => {
      const body = JSON.stringify({ active: false })
      const response = await api.send('/suite/echo', method, 'application/scim+json', body)

      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ method, body: { active: false } })
    }),
  )

  it('refuses a content type Authward does not read', () =>
    withApp(async (api) => {
      const response = await api.send('/suite/echo', 'POST', 'text/plain', '{"a":1}')
      expect(response.status).toBe(415)
    }))
}
