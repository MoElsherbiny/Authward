// @vitest-environment happy-dom
import axe from 'axe-core'
import { afterEach, describe, expect, it } from 'vitest'
import { mountDevtools } from '../src/panel'
import type { DevtoolsState } from '../src/types'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']
const WIDGET_IGNORED = ['color-contrast', 'region', 'landmark-one-main', 'page-has-heading-one']

const STATE: DevtoolsState = {
  user: { id: 'u1', name: 'Ada', email: 'ada@example.com', emailVerified: true },
  session: {
    id: 's1',
    createdAt: '2026-12-23T08:00:00.000Z',
    expiresAt: '2026-12-30T08:00:00.000Z',
    ipAddress: null,
    userAgent: null,
  },
  plugins: ['two-factor', 'devtools'],
  settings: {
    basePath: '/api/auth',
    baseURL: null,
    rateLimit: true,
    cookiePrefix: 'authward',
    secureCookies: null,
  },
  events: [
    { type: 'sign-in.succeeded', at: '2026-12-23T08:00:00.000Z', ipAddress: null, userAgent: null },
  ],
}

async function hostViolations(): Promise<string[]> {
  const host = document.querySelector<HTMLElement>('[data-authward-devtools]')
  if (!host) throw new Error('Expected devtools host element to be mounted')
  const result = await axe.run(host, {
    runOnly: { type: 'tag', values: TAGS },
    rules: Object.fromEntries(WIDGET_IGNORED.map((id) => [id, { enabled: false }])),
    resultTypes: ['violations'],
  })
  return result.violations.flatMap((rule) =>
    rule.nodes.map((node) => `${rule.id}: ${node.target.join(' ')}`),
  )
}

afterEach(() => document.body.replaceChildren())

describe('devtools panel axe-core WCAG 2.2 AA audit', () => {
  it('passes axe when closed and when open with loaded session data', async () => {
    const panel = mountDevtools({
      fetch: async () => new Response(JSON.stringify(STATE), { status: 200 }),
    })

    expect(await hostViolations()).toEqual([])

    await panel.open()
    expect(await hostViolations()).toEqual([])

    panel.unmount()
  })

  it('passes axe when open with an error status message', async () => {
    const panel = mountDevtools({
      fetch: async () => new Response(null, { status: 401 }),
    })

    await panel.open()
    expect(await hostViolations()).toEqual([])

    panel.unmount()
  })
})
