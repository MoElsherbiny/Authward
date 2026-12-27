import { emitEvent } from '@authward/core'
import { admin, apiKey, auditLog, organization, sso, webhooks } from '@authward/plugins'
import { describe, expect, it } from 'vitest'
import { STYLES } from '../src/styles'
import { openAdmin, setup, withTotp } from './fixtures'

function parseHex(hex: string): readonly [number, number, number] {
  const clean = hex.replace('#', '')
  const full = clean.length === 3 ? [...clean].map((c) => c + c).join('') : clean
  return [
    Number.parseInt(full.slice(0, 2), 16),
    Number.parseInt(full.slice(2, 4), 16),
    Number.parseInt(full.slice(4, 6), 16),
  ]
}

function luminance(hex: string): number {
  const [r, g, b] = parseHex(hex).map((channel) => {
    const s = channel / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0)
}

function contrastRatio(fg: string, bg: string): number {
  const l1 = luminance(fg)
  const l2 = luminance(bg)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

function extractTokens(block: string): Map<string, string> {
  const map = new Map<string, string>()
  for (const match of block.matchAll(/--([a-z-]+):(#[0-9a-f]{3,6})\b/gi)) {
    const name = match[1]
    const color = match[2]
    if (name && color) map.set(name, color)
  }
  return map
}

function assertMainLandmark(html: string): void {
  const opens = html.match(/<main\b[^>]*>/g) ?? []
  const closes = html.match(/<\/main>/g) ?? []
  expect(opens).toHaveLength(1)
  expect(closes).toHaveLength(1)
  expect(html).toMatch(/<main\b[^>]*>[\s\S]*<h1>[\s\S]*<\/main>/)
}

function assertNoEmptyTableHeaders(html: string): void {
  const headers = [...html.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/g)]
  for (const [, inner] of headers) {
    // Something other than a space, outside any tag.
    expect(`>${inner}<`).toMatch(/>[^<>]*[^<>\s][^<>]*</)
  }
}

describe('dashboard WCAG 2.2 AA accessibility', () => {
  it('wraps every gate page in a <main> landmark', async () => {
    // Signed-out
    const signedOutWorld = setup({ signInURL: '/login' })
    const visitor = await signedOutWorld.person('Visitor')
    visitor.browser.cookies.clear()
    const signedOut = await visitor.browser.page('/users')

    // Forbidden
    const member = await signedOutWorld.person('Member')
    const forbidden = await member.browser.page()

    // Step-up (no 2FA)
    const noTwoFa = await signedOutWorld.person('BossNo2fa', 'admin')
    const noTwoFaGate = await noTwoFa.browser.page()

    // Step-up (with 2FA and an error notice)
    const withTwoFa = await signedOutWorld.person('Boss2fa', 'admin')
    await withTotp(withTwoFa.browser)
    const stepUp = await withTwoFa.browser.page('/?error=INVALID_TWO_FACTOR_CODE')

    // Not found
    const { boss } = await openAdmin()
    const notFound = await boss.browser.page('/does-not-exist')

    for (const page of [signedOut, forbidden, noTwoFaGate, stepUp, notFound]) {
      assertMainLandmark(page.html)
    }
    // Step-up notice must be inside <main> so no page content sits outside landmarks.
    expect(stepUp.html).toMatch(/<main\b[^>]*>[\s\S]*class="notice bad"[\s\S]*<\/main>/)
  })

  it('has <main>, zero empty <th> headers, and aria-hidden breadcrumb separators on all framed pages', async () => {
    const fetch = async () => new Response(null, { status: 500 })
    const app = setup({ stepUpWithin: false }, [
      admin(),
      auditLog(),
      organization(),
      sso(),
      apiKey(),
      webhooks({ fetch, resolveHost: null, retrySchedule: [] }),
    ])
    const boss = await app.person('Boss', 'admin')
    const ada = await app.person('Ada')
    const context = await app.auth.$context
    await context.store.create('organization', { id: 'org-1', name: 'Acme Org', slug: 'acme-org' })
    await context.store.create('ssoConnection', {
      organizationId: 'org-1',
      providerId: 'p1',
      name: 'Okta',
      issuer: 'https://acme.okta.example',
      clientId: 'c',
      clientSecret: 's',
      scopes: [],
      trustUnverifiedEmail: false,
      roleMapping: {},
      enabled: true,
    })
    await (
      app.auth.api as unknown as {
        createWebhookEndpoint(input: { readonly body: Record<string, unknown> }): Promise<unknown>
      }
    ).createWebhookEndpoint({
      body: {
        url: 'https://hooks.example.com/hook',
        events: ['user.updated'],
        organizationId: 'org-1',
      },
    })
    await emitEvent(
      { context },
      { type: 'user.updated', userId: ada.id, detail: { organizationId: 'org-1' } },
    )
    await expect
      .poll(() => context.store.count('webhookDelivery', [{ field: 'status', value: 'dead' }]))
      .toBe(1)

    const paths = [
      '',
      '/users',
      `/users/${ada.id}`,
      '/sessions',
      '/organizations',
      '/connections',
      '/api-keys',
      '/webhooks',
      '/audit-log',
    ]

    for (const path of paths) {
      const { status, html } = await boss.browser.page(path)
      expect(status).toBe(200)
      assertMainLandmark(html)
      assertNoEmptyTableHeaders(html)
      expect(html).toContain('<span class="sep" aria-hidden="true">/</span>')
    }

    const detail = await boss.browser.page(`/users/${ada.id}`)
    const hooks = await boss.browser.page('/webhooks')
    expect(detail.html).toContain('<th scope="col"><span class="sr-only">Actions</span></th>')
    expect(hooks.html).toContain('<th scope="col"><span class="sr-only">Actions</span></th>')
    expect(STYLES).toContain('.sr-only{')
  })

  it('meets WCAG 2.2 AA contrast (>= 4.5:1) across light and dark semantic tokens', () => {
    const [lightBlock = '', darkBlock = ''] = STYLES.split('@media (prefers-color-scheme:dark)')
    const light = extractTokens(lightBlock)
    const dark = extractTokens(darkBlock)

    const okLight = light.get('ok') ?? ''
    expect(okLight.toLowerCase()).toBe('#0a753d')
    expect(contrastRatio(okLight, light.get('ok-bg') ?? '')).toBeGreaterThanOrEqual(5.0)
    expect(contrastRatio(okLight, light.get('surface') ?? '')).toBeGreaterThanOrEqual(5.0)

    const pairs: readonly (readonly [string, string])[] = [
      ['fg', 'bg'],
      ['fg', 'surface'],
      ['muted', 'bg'],
      ['muted', 'surface'],
      ['ok', 'ok-bg'],
      ['ok', 'surface'],
      ['warn', 'warn-bg'],
      ['bad', 'bad-bg'],
      ['bad-fg', 'bad'],
    ]

    for (const [fg, bg] of pairs) {
      expect(contrastRatio(light.get(fg) ?? '', light.get(bg) ?? '')).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(dark.get(fg) ?? '', dark.get(bg) ?? '')).toBeGreaterThanOrEqual(4.5)
    }
  })
})
