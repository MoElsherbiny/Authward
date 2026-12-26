import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { mcpCommand } from '../src/commands/mcp'
import { indexOf } from '../src/mcp/docs-index'
import { handleMessage } from '../src/mcp/protocol'
import { initIo, initProject, installSkill } from './init-helpers'

const index = indexOf([
  {
    id: 'core/sessions',
    title: 'Sessions',
    text: '# Sessions\n\nIntro.\n\n## Cookie cache\n\nThe cookie cache keeps the session in a signed cookie.\n',
  },
  { id: 'core', title: 'Core', text: '# Core\n\nUse createAuth.\n' },
])

function call(method: string, params?: unknown, id: unknown = 1): Record<string, unknown> {
  const line = handleMessage(JSON.stringify({ jsonrpc: '2.0', id, method, params }), index, '1.2.3')
  return JSON.parse(line ?? 'null') as Record<string, unknown>
}

function textOf(response: Record<string, unknown>): string {
  return (response.result as { content: { text: string }[] }).content[0]?.text ?? ''
}

describe('docs MCP protocol', () => {
  it('agrees on a protocol version the client asks for and lists read-only tools', () => {
    // Arrange / Act
    const init = call('initialize', { protocolVersion: '2025-06-18', capabilities: {} })
    const list = call('tools/list')
    // Assert
    expect(init.result).toMatchObject({
      protocolVersion: '2025-06-18',
      serverInfo: { name: 'authward-docs', version: '1.2.3' },
    })
    const tools = (list.result as { tools: { name: string; annotations: object }[] }).tools
    expect(tools.map((t) => t.name)).toEqual(['list_docs', 'search_docs', 'read_doc'])
    for (const tool of tools) expect(tool.annotations).toMatchObject({ readOnlyHint: true })
  })

  it('answers its newest version when the client asks for one it does not know', () => {
    // Arrange / Act
    const init = call('initialize', { protocolVersion: '1999-01-01' })
    // Assert
    expect((init.result as { protocolVersion: string }).protocolVersion).toBe('2025-11-25')
  })

  it('searches sections and reads a page or one section', () => {
    // Arrange / Act
    const found = textOf(
      call('tools/call', { name: 'search_docs', arguments: { query: 'cookie cache' } }),
    )
    const page = textOf(call('tools/call', { name: 'read_doc', arguments: { id: 'core' } }))
    const section = textOf(
      call('tools/call', {
        name: 'read_doc',
        arguments: { id: 'core/sessions', section: 'Cookie cache' },
      }),
    )
    // Assert
    expect(found).toContain('core/sessions › Cookie cache')
    expect(page).toContain('Use createAuth.')
    expect(section).toMatch(/^## Cookie cache/)
  })

  it('reads only pages in the index, so a path cannot reach other files', () => {
    // Arrange / Act
    const response = call('tools/call', { name: 'read_doc', arguments: { id: '../../package' } })
    // Assert
    expect(response.result).toMatchObject({ isError: true })
  })

  it('reports unknown tools, unknown methods, bad JSON and batches as JSON-RPC errors', () => {
    // Arrange / Act
    const tool = call('tools/call', { name: 'write_file', arguments: {} })
    const method = call('resources/list')
    const parse = JSON.parse(handleMessage('{oops', index, '1') ?? '{}')
    const batch = JSON.parse(handleMessage('[]', index, '1') ?? '{}')
    // Assert
    expect(tool.error).toMatchObject({ code: -32602 })
    expect(method.error).toMatchObject({ code: -32601 })
    expect(parse.error).toMatchObject({ code: -32700 })
    expect(batch.error).toMatchObject({ code: -32600 })
  })

  it('sends nothing back for a notification', () => {
    // Arrange / Act
    const line = handleMessage(
      JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
      index,
      '1',
    )
    // Assert
    expect(line).toBeUndefined()
  })

  it('ranks multi-term matches higher and centers snippets on matched terms', () => {
    // Arrange
    const custom = indexOf([
      {
        id: 'core/one',
        title: 'One',
        text: `# One\n\n## Repeated\n\n${'alpha '.repeat(20)}\n`,
      },
      {
        id: 'core/two',
        title: 'Two',
        text: `# Two\n\n## Both\n\n${'filler '.repeat(60)}beta and alpha together.\n`,
      },
      {
        id: 'core/three',
        title: 'Three',
        text: `# Three\n\n## SecondTermOnly\n\n${'padding '.repeat(60)}beta appears late.\n`,
      },
    ])

    // Act
    const ranked = JSON.parse(
      handleMessage(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'search_docs', arguments: { query: 'alpha beta' } },
        }),
        custom,
        '1',
      ) ?? '{}',
    ) as Record<string, unknown>
    const result = textOf(ranked)
    const lateOnly = JSON.parse(
      handleMessage(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name: 'search_docs', arguments: { query: 'missing beta' } },
        }),
        custom,
        '1',
      ) ?? '{}',
    ) as Record<string, unknown>

    // Assert
    expect(result.indexOf('core/two › Both')).toBeLessThan(result.indexOf('core/one › Repeated'))
    expect(textOf(lateOnly)).toContain('beta appears late.')
  })
})

describe('authward mcp', () => {
  it('serves the docs of the installed packages over stdio, writing only JSON-RPC', async () => {
    // Arrange
    const root = initProject({ dependencies: { '@authward/core': '1.0.0' } })
    const dir = installSkill(root, 'core')
    writeFileSync(
      join(dir, 'skill/references/sessions.md'),
      '# Sessions\n\n## Cookie cache\n\nCached.\n',
    )
    const input = new PassThrough()
    const output = new PassThrough()
    const chunks: string[] = []
    output.on('data', (chunk: Buffer) => chunks.push(chunk.toString()))
    const io = initIo(root)

    // Act
    const done = mcpCommand([], io, { input, output })
    input.write(
      `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_docs', arguments: {} } })}\n`,
    )
    input.end()
    const code = await done

    // Assert
    expect(code).toBe(0)
    const lines = chunks.join('').trim().split('\n')
    expect(lines).toHaveLength(1)
    const text = JSON.parse(lines[0] ?? '{}').result.content[0].text as string
    expect(text).toContain('- core: core')
    expect(text).toContain('- core/api: core API')
    expect(text).toContain('- core/sessions: Sessions')
    expect(io.errors.join(' ')).toContain('3 pages from 1 packages')
  })

  it('reads headings after CRLF frontmatter in installed skill references', async () => {
    const root = initProject({ dependencies: { '@authward/core': '1.0.0' } })
    const dir = installSkill(root, 'core')
    writeFileSync(
      join(dir, 'skill/references/crlf.md'),
      '---\r\nname: crlf\r\n---\r\n# Windows Heading\r\n\r\nText.\r\n',
    )
    const input = new PassThrough()
    const output = new PassThrough()
    const chunks: string[] = []
    output.on('data', (chunk: Buffer) => chunks.push(chunk.toString()))

    const done = mcpCommand([], initIo(root), { input, output })
    input.write(
      `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_docs', arguments: {} } })}\n`,
    )
    input.end()
    await done

    const text = JSON.parse(chunks.join('').trim()).result.content[0].text as string
    expect(text).toContain('- core/crlf: Windows Heading')
  })
})
