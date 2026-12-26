import { describe, expect, it } from 'vitest'
import { BASE, openAdmin, setup, tokenIn, withTotp } from './fixtures'

describe('who gets in', () => {
  it('asks a signed-out visitor to sign in', async () => {
    // Arrange
    const { person } = setup({ signInURL: '/login' })
    const { browser } = await person('Ada')
    browser.cookies.clear()

    // Act
    const answer = await browser.page('/users')

    // Assert
    expect(answer.status).toBe(401)
    expect(answer.html).toContain('action="/login"')
  })

  it('refuses a signed-in user without the admin role', async () => {
    // Arrange
    const { person } = setup()
    const { browser } = await person('Ada')

    // Act
    const answer = await browser.page()

    // Assert
    expect(answer.status).toBe(403)
    expect(answer.html).not.toContain('Users</a>')
  })

  it('asks an admin without two-factor to turn it on first', async () => {
    // Arrange
    const { person } = setup()
    const { browser } = await person('Boss', 'admin')

    // Act
    const answer = await browser.page()

    // Assert
    expect(answer.status).toBe(403)
    expect(answer.html).toContain('Turn on two-factor')
  })

  it('opens after the admin confirms a second factor', async () => {
    // Arrange
    const { person } = setup()
    const { browser } = await person('Boss', 'admin')
    const code = await withTotp(browser)
    const gate = await browser.page()

    // Act
    const sent = await browser.form('/actions/step-up', {
      token: tokenIn(gate.html),
      code: await code(30_000),
    })
    const home = await browser.page()

    // Assert
    expect(gate.status).toBe(403)
    expect(sent.status).toBe(303)
    expect(sent.headers.get('location')).toBe('/auth-admin?done=stepped-up')
    expect(home.status).toBe(200)
    expect(home.html).toContain('Overview')
  })

  it('stays closed after a wrong code', async () => {
    // Arrange
    const { person } = setup()
    const { browser } = await person('Boss', 'admin')
    await withTotp(browser)
    const gate = await browser.page()

    // Act
    const sent = await browser.form('/actions/step-up', {
      token: tokenIn(gate.html),
      code: '000000',
    })
    const after = await browser.page()

    // Assert
    expect(sent.headers.get('location')).toMatch(/^\/auth-admin\?error=[A-Z_]+$/)
    expect(after.status).toBe(403)
  })

  it('refuses an empty step-up code', async () => {
    // Arrange
    const { person } = setup()
    const { browser } = await person('Boss', 'admin')
    await withTotp(browser)
    const gate = await browser.page()

    // Act
    const sent = await browser.form('/actions/step-up', { token: tokenIn(gate.html), code: ' ' })

    // Assert
    expect(sent.headers.get('location')).toBe('/auth-admin?error=VALIDATION_ERROR')
  })

  it('skips the second factor when stepUpWithin is false', async () => {
    // Arrange
    const { person } = setup({ stepUpWithin: false })
    const { browser } = await person('Boss', 'admin')

    // Act
    const answer = await browser.page()

    // Assert
    expect(answer.status).toBe(200)
  })

  it('refuses user actions before the second factor is confirmed', async () => {
    // Arrange
    const { person } = setup()
    const boss = await person('Boss', 'admin')
    const ada = await person('Ada')
    await withTotp(boss.browser)
    const gate = await boss.browser.page()

    // Act
    const sent = await boss.browser.form('/actions/ban', {
      token: tokenIn(gate.html),
      userId: ada.id,
      length: '0',
    })

    // Assert
    expect(sent.headers.get('location')).toBe('/auth-admin')
  })
})

describe('responses', () => {
  it('sends strict security headers on every page', async () => {
    // Arrange
    const { boss } = await openAdmin()

    // Act
    const { response, html } = await boss.browser.page()

    // Assert
    const csp = response.headers.get('content-security-policy') ?? ''
    expect(csp).toContain("default-src 'none'")
    expect(csp).toContain("frame-ancestors 'none'")
    expect(csp).toContain("form-action 'self'")
    expect(csp).not.toContain('script-src')
    expect(response.headers.get('cache-control')).toContain('no-store')
    expect(response.headers.get('x-frame-options')).toBe('DENY')
    expect(response.headers.get('referrer-policy')).toBe('no-referrer')
    expect(html).not.toContain('<script')
  })

  it('answers 404 for an unknown page and for paths outside the dashboard', async () => {
    // Arrange
    const { boss, dashboard } = await openAdmin()

    // Act
    const unknown = await boss.browser.page('/nope')
    const outside = await dashboard.handler(new Request(`${BASE}/elsewhere`))
    const badAction = await boss.browser.form('/actions/Nope!', {})

    // Assert
    expect(unknown.status).toBe(404)
    expect(outside.status).toBe(404)
    expect(badAction.status).toBe(404)
  })

  it('answers 405 for other methods', async () => {
    // Arrange
    const { dashboard } = setup()

    // Act
    const answer = await dashboard.handler(new Request(`${BASE}/auth-admin`, { method: 'DELETE' }))

    // Assert
    expect(answer.status).toBe(405)
    expect(answer.headers.get('allow')).toBe('GET, HEAD, POST')
  })

  it('answers a plain 500 without details when something breaks', async () => {
    // Arrange
    const { dashboard } = setup()
    const broken = new Request(`${BASE}/auth-admin`)
    Object.defineProperty(broken, 'url', { get: () => 'not a url' })

    // Act
    const answer = await dashboard.handler(broken)

    // Assert
    expect(answer.status).toBe(500)
    expect(await answer.text()).toBe('Something went wrong.')
  })
})
