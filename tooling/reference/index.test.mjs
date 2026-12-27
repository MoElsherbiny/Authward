import { describe, expect, it } from 'vitest'
import { floorOf, releaseLine } from '../ci/peers.mjs'
import { renderCompatibility } from './compatibility.mjs'
import { extract } from './extract.mjs'
import { clientMethod, endpointDoc } from './index.mjs'
import { code, renderEndpoints, renderEvents } from './render.mjs'
import { commentOf, firstParagraph } from './source.mjs'

function sourceOf(text, file = 'packages/plugins/src/x.ts') {
  return [{ file, text }]
}

describe('clientMethod', () => {
  it('camel-cases each path segment', () => {
    // Arrange
    const path = '/organization/list-members'
    // Act
    const method = clientMethod(path)
    // Assert
    expect(method).toBe('authClient.organization.listMembers')
  })

  it('gives no client call for a path with a parameter', () => {
    // Arrange / Act
    const method = clientMethod('/saml/acs/:providerId')
    // Assert
    expect(method).toBeUndefined()
  })
})

describe('firstParagraph', () => {
  it('keeps the first paragraph on one line and turns links into code or their text', () => {
    // Arrange
    const text = 'Uses {@link createAuth } and\n{@link Options | the options}.\n\nMore detail.'

    // Act
    const result = firstParagraph(text)

    // Assert
    expect(result).toBe('Uses `createAuth` and the options.')
  })

  it('rejoins scoped package names split off by the TypeScript JSDoc parser', () => {
    const target = {
      getDocumentationComment: () => [{ kind: 'text', text: 'Run `npx' }],
      getJsDocTags: () => [
        { name: 'authward', text: [{ kind: 'text', text: '/cli reseal` before dropping it.' }] },
        { name: 'example', text: [{ kind: 'text', text: 'ignored example' }] },
      ],
    }

    expect(commentOf(undefined, target)).toBe('Run `npx @authward/cli reseal` before dropping it.')
  })
})

describe('endpointDoc', () => {
  it('drops the "Builds" lead-in and capitalizes the rest', () => {
    // Arrange
    const doc = 'Builds `POST /device/token`, which the device polls until approved.'
    // Act
    const text = endpointDoc(doc)
    // Assert
    expect(text).toBe('The device polls until approved.')
  })
})

describe('extract', () => {
  it('finds codes, events and endpoints in source', () => {
    // Arrange
    const sources = sourceOf(`
      export const DEMO_ERROR_CODES = { DEMO_GONE: 404 } as const
      const DEMO_MESSAGES = { DEMO_GONE: 'It is gone.' }
      export const demo = {
        /** Lists the demos. */
        listDemos: createEndpoint('/demo/list', { method: 'GET' }, async (ctx) => {
          await emitEvent(ctx, { type: 'demo.listed' })
        }),
      }
    `)
    // Act
    const found = extract(sources)
    // Assert
    expect(found.codes).toEqual([
      { code: 'DEMO_GONE', status: 404, pkg: '@authward/plugins', message: 'It is gone.' },
    ])
    expect(found.events).toEqual([{ type: 'demo.listed', pkg: '@authward/plugins' }])
    expect(found.endpoints[0]).toMatchObject({
      path: '/demo/list',
      method: 'GET',
      key: 'listDemos',
      doc: 'Lists the demos.',
    })
  })

  it('finds events that a helper names with a prefix, within its own folder', () => {
    // Arrange
    const helper = `export function audit(ctx, type) {
      return emitEvent(ctx, { type: \`admin.\${type}\` })
    }`
    const calls = `
      const note = (ctx, action) => audit(ctx, action)
      audit(ctx, again ? 'user-invited-again' : 'user-invited')
      note(ctx, 'noted')
    `
    // Act
    const { events } = extract([
      { file: 'packages/plugins/src/admin/service.ts', text: helper },
      { file: 'packages/plugins/src/admin/users.ts', text: calls },
      { file: 'packages/plugins/src/other/users.ts', text: `audit(ctx, 'unrelated')` },
    ])
    // Assert
    expect(events.map((event) => event.type)).toEqual([
      'admin.noted',
      'admin.user-invited',
      'admin.user-invited-again',
    ])
  })

  it('uses the name an endpoint is given on auth.api, not its variable name', () => {
    // Arrange
    const sources = sourceOf(`
      const purgeData = createEndpoint('/purge', { method: 'POST' }, async () => null)
      const listData = createEndpoint('/list', { method: 'GET' }, async () => null)
      export const endpoints = { purge: purgeData, listData }
    `)
    // Act
    const found = extract(sources)
    // Assert
    expect(found.endpoints.map((e) => e.key)).toEqual(['listData', 'purge'])
  })
})

describe('render', () => {
  it('escapes pipes and leaves backslashes as they are, as GitHub renders them', () => {
    expect(code('a | b')).toBe('`a \\| b`')
    expect(code('p\\q')).toBe('`p\\q`')
    expect(code('it`s')).toBe("`it's`")
    const events = renderEvents([{ type: 'a.b', pkg: 'p' }], { 'a.b': 'x | y\n\\* z' })
    expect(events).toContain('x \\| y \\* z')
  })

  it('shows auth.api for a server-only route and the client call otherwise', () => {
    // Arrange
    const endpoints = [
      {
        path: '/demo/list',
        method: 'GET',
        pkg: '@authward/plugins',
        key: 'listDemos',
        doc: 'Lists. More.',
      },
      {
        path: '/demo/purge',
        method: 'POST',
        pkg: '@authward/plugins',
        key: 'purgeDemos',
        serverOnly: true,
        doc: 'Purges.',
      },
    ]
    // Act
    const markdown = renderEndpoints(endpoints)
    // Assert
    expect(markdown).toContain('| `GET` | `/demo/list` | `authClient.demo.list` | Lists. |')
    expect(markdown).toContain('`auth.api.purgeDemos`')
  })

  it('escapes pipes in event descriptions', () => {
    // Arrange / Act
    const markdown = renderEvents([{ type: 'a.b', pkg: 'p' }], { 'a.b': 'x | y' })
    // Assert
    expect(markdown).toContain('x \\| y')
  })
})

describe('compatibility', () => {
  it.each([
    ['>=5 <6', '5.0.0'],
    ['>=0.28 <0.30', '0.28.0'],
    ['>=1.4.24 <2', '1.4.24'],
    ['^7.1', '7.1.0'],
  ])('reads the lowest version of %s', (range, floor) => {
    expect(floorOf(range)).toBe(floor)
  })

  it.each(['*', '<5', 'workspace:^'])('refuses to guess for %s', (range) => {
    expect(() => floorOf(range)).toThrow(range)
  })

  it('names the release line a version belongs to', () => {
    expect(['^5.12.10', '0.45.4', 'npm:h3@^1.15.0'].map(releaseLine)).toEqual([
      '5.x',
      '0.45.x',
      '1.x',
    ])
  })

  it('writes one row per peer', () => {
    const peer = { name: 'h3', range: '>=1.13 <3', floor: '1.13.0', tested: '2.x', optional: true }

    const page = renderCompatibility([{ name: '@authward/nuxt', peers: [peer] }])

    expect(page).toContain('| `@authward/nuxt` | `h3` (optional) | `>=1.13 <3` | 1.13.0 | 2.x |')
  })
})
