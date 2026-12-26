import { AuthwardError } from '@authward/core'
import { describe, expect, it } from 'vitest'
import { readForm } from '../src/actions'
import { BASE, openAdmin } from './fixtures'

async function expectPayloadTooLarge(promise: Promise<unknown>): Promise<void> {
  try {
    await promise
    expect.unreachable('Expected PAYLOAD_TOO_LARGE')
  } catch (error) {
    expect(error).toBeInstanceOf(AuthwardError)
    const authError = error as AuthwardError
    expect(authError.code).toBe('PAYLOAD_TOO_LARGE')
    expect(authError.status).toBe(413)
  }
}

describe('dashboard readForm body limit', () => {
  it('rejects oversized content-length before reading the stream', async () => {
    let pulled = false
    const body = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          pulled = true
          controller.enqueue(new TextEncoder().encode('a=1'))
          controller.close()
        },
      },
      { highWaterMark: 0 },
    )
    const request = new Request(`${BASE}/auth-admin/actions/ban`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'content-length': String(1_048_576 + 1),
      },
      body,
      duplex: 'half',
    } as RequestInit)

    await expectPayloadTooLarge(readForm(request))
    expect(pulled).toBe(false)
    expect(request.bodyUsed).toBe(false)
  })

  it('rejects streamed bodies exceeding maxBodySize early and cancels the stream', async () => {
    let pulls = 0
    let cancelled = false
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1
        controller.enqueue(new Uint8Array(64).fill(97))
        if (pulls >= 20) controller.close()
      },
      cancel() {
        cancelled = true
      },
    })
    const request = new Request(`${BASE}/auth-admin/actions/ban`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'content-length': '10',
      },
      body,
      duplex: 'half',
    } as RequestInit)

    await expectPayloadTooLarge(readForm(request, 128))
    expect(cancelled).toBe(true)
    expect(pulls).toBeLessThan(20)
  })

  it('enforces default 1_048_576 byte limit on streamed bodies', async () => {
    const chunk = new Uint8Array(256 * 1024).fill(97)
    let count = 0
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        count += 1
        controller.enqueue(chunk)
        if (count >= 5) controller.close()
      },
    })
    const request = new Request(`${BASE}/auth-admin/actions/ban`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
      duplex: 'half',
    } as RequestInit)

    await expectPayloadTooLarge(readForm(request))
  })

  it('counts UTF-8 byte length rather than UTF-16 code units', async () => {
    // 30 4-byte emoji = 120 UTF-8 bytes (> 100), though only 60 UTF-16 code units
    const value = '😀'.repeat(30)
    const request = new Request(`${BASE}/auth-admin/actions/ban`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: value,
    })

    await expectPayloadTooLarge(readForm(request, 100))
  })

  it('returns null for non-form content types without throwing', async () => {
    const request = new Request(`${BASE}/auth-admin/actions/ban`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-length': String(2_000_000),
      },
      body: '{}',
    })

    expect(await readForm(request)).toBeNull()
  })

  it('returns HTTP 413 from dashboard.handler when an action form exceeds maxBodySize', async () => {
    const { dashboard, boss, token } = await openAdmin({ maxBodySize: 128 })
    const cookie = [...boss.browser.cookies].map(([k, v]) => `${k}=${v}`).join('; ')

    const byHeader = await dashboard.handler(
      new Request(`${BASE}/auth-admin/actions/ban`, {
        method: 'POST',
        headers: {
          origin: BASE,
          cookie,
          'content-type': 'application/x-www-form-urlencoded',
          'content-length': '500',
        },
        body: new URLSearchParams({ token, reason: 'x'.repeat(500) }).toString(),
      }),
    )

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(`token=${token}&reason=${'a'.repeat(200)}`))
        controller.close()
      },
    })
    const byStream = await dashboard.handler(
      new Request(`${BASE}/auth-admin/actions/ban`, {
        method: 'POST',
        headers: {
          origin: BASE,
          cookie,
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: stream,
        duplex: 'half',
      } as RequestInit),
    )

    expect(byHeader.status).toBe(413)
    expect(byHeader.headers.get('cache-control')).toBe('no-store')
    expect(byHeader.headers.get('x-content-type-options')).toBe('nosniff')
    expect(byHeader.headers.get('x-frame-options')).toBe('DENY')
    expect(byStream.status).toBe(413)
  })
})
