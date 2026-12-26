import { emitEvent } from '@authward/core'
import { admin, apiKey, auditLog, organization, sso, webhooks } from '@authward/plugins'
import axe, { type AxeResults } from 'axe-core'
import { Window } from 'happy-dom'
import { describe, expect, it } from 'vitest'
import { openAdmin, setup, withTotp } from './fixtures'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']

async function pageViolations(html: string): Promise<string[]> {
  const win = new Window({ url: 'https://app.example.com/admin' })
  try {
    win.document.open()
    win.document.write(html)
    win.document.close()
    win.eval(axe.source)
    const runner = (
      win as unknown as {
        axe: {
          run(
            context: unknown,
            options: {
              runOnly: { type: 'tag'; values: string[] }
              rules: Record<string, { enabled: boolean }>
              resultTypes: string[]
            },
          ): Promise<AxeResults>
        }
      }
    ).axe
    const result = await runner.run(win.document.documentElement, {
      runOnly: { type: 'tag', values: TAGS },
      // happy-dom has no paint engine; semantic token contrast is verified mathematically in accessibility.test.ts.
      rules: { 'color-contrast': { enabled: false } },
      resultTypes: ['violations'],
    })
    return result.violations.flatMap((rule) =>
      rule.nodes.map((node) => `${rule.id}: ${node.target.join(' ')}`),
    )
  } finally {
    await win.happyDOM.close()
  }
}

describe('dashboard axe-core WCAG 2.2 AA audit', () => {
  it('passes axe with zero violations across all gate pages', async () => {
    const world = setup({ signInURL: '/login' })
    const visitor = await world.person('Visitor')
    visitor.browser.cookies.clear()
    const signedOut = await visitor.browser.page('/users')

    const member = await world.person('Member')
    const forbidden = await member.browser.page()

    const noTwoFa = await world.person('BossNo2fa', 'admin')
    const stepUpNo2fa = await noTwoFa.browser.page()

    const withTwoFa = await world.person('Boss2fa', 'admin')
    await withTotp(withTwoFa.browser)
    const stepUpError = await withTwoFa.browser.page('/?error=INVALID_TWO_FACTOR_CODE')

    const { boss } = await openAdmin()
    const notFound = await boss.browser.page('/does-not-exist')

    for (const page of [signedOut, forbidden, stepUpNo2fa, stepUpError, notFound]) {
      expect(await pageViolations(page.html)).toEqual([])
    }
  })

  it('passes axe with zero violations across all framed admin pages', async () => {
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
      expect(await pageViolations(html)).toEqual([])
    }
  })
})
