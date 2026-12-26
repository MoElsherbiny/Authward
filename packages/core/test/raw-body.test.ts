import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { createEndpoint } from '../src/index'
import { BASE, emailAuth } from './fixtures/email-auth'

const echo = createEndpoint(
  '/raw',
  { method: 'POST', body: z.string(), rawBody: true, skipOriginCheck: true },
  (ctx) => ({ text: ctx.body }),
)

const send = (body: string, maxBodySize?: number) =>
  emailAuth({
    plugins: [{ id: 'raw', endpoints: { echo } }],
    ...(maxBodySize ? { advanced: { maxBodySize } } : {}),
  }).auth.handler(new Request(`${BASE}/api/auth/raw`, { method: 'POST', body }))

describe('an endpoint with rawBody', () => {
  it('gets the exact text, whatever its type', async () => {
    // Arrange
    const text = ' {"b": 1,\n "a":"é"} '

    // Act
    const response = await send(text)

    // Assert
    expect(await response.json()).toEqual({ text })
  })

  it('still refuses a body over the limit', async () => {
    // Act
    const response = await send('x'.repeat(2000), 1024)

    // Assert
    expect(response.status).toBe(413)
  })
})
