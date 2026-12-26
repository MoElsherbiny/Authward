import { describe, expect, it } from 'vitest'
import { BASE, emailAuth } from './fixtures/email-auth'

describe('rate limits in a browser tab', () => {
  it('shows a person in a browser tab the error page, not JSON', async () => {
    // Arrange
    const { auth } = emailAuth({
      rateLimit: { window: 60, max: 1 },
      advanced: { ipAddressHeaders: ['x-client-ip'] },
    })
    const open = (path: string) => {
      const headers = { 'x-client-ip': '203.0.113.9', 'sec-fetch-mode': 'navigate' }
      return auth.handler(new Request(`${BASE}/api/auth${path}`, { headers }))
    }
    await open('/ok')

    // Act
    const over = await open('/ok')
    const page = await open('/error?error=too_many_requests')
    const pageOver = await open('/error?error=too_many_requests')

    // Assert
    expect(over.status).toBe(303)
    expect(over.headers.get('location')).toBe('/api/auth/error?error=too_many_requests')
    expect(Number(over.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(over.headers.get('cache-control')).toBe('no-store')
    expect(over.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
    expect(await page.text()).toContain('too_many_requests')
    expect(pageOver.status).toBe(429)
  })
})
