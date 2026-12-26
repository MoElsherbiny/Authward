import type { DocsIndex } from './docs-index'
import { callTool, TOOLS } from './tools'

/** MCP protocol versions this server speaks, newest first. */
export const PROTOCOL_VERSIONS: readonly string[] = [
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
]

type Id = string | number | null

interface Request {
  readonly jsonrpc?: unknown
  readonly id?: unknown
  readonly method?: unknown
  readonly params?: unknown
}

function isId(value: unknown): value is Id {
  return typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))
}

function reply(id: Id, result: unknown): string {
  return JSON.stringify({ jsonrpc: '2.0', id, result })
}

function failure(id: Id, code: number, message: string): string {
  return JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } })
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function initialize(params: Record<string, unknown>, version: string): unknown {
  const asked = params.protocolVersion
  return {
    protocolVersion:
      typeof asked === 'string' && PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
    capabilities: { tools: { listChanged: false } },
    serverInfo: { name: 'authward-docs', title: 'Authward docs', version },
    instructions:
      'Docs for the Authward packages installed in this project. Search them with search_docs, then read a page with read_doc.',
  }
}

/** Answers a request that has an id. */
function answer(
  id: Id,
  method: string,
  params: unknown,
  index: DocsIndex,
  version: string,
): string {
  if (method === 'initialize') return reply(id, initialize(record(params), version))
  if (method === 'ping') return reply(id, {})
  if (method === 'tools/list') return reply(id, { tools: TOOLS })
  if (method === 'tools/call') {
    const { name, arguments: args } = record(params)
    const result = callTool(index, name, record(args))
    return result ? reply(id, result) : failure(id, -32602, `Unknown tool: ${String(name)}`)
  }
  return failure(id, -32601, `Method not found: ${method}`)
}

/**
 * Handles one line of JSON-RPC from the client and returns the line to send back, or
 * `undefined` for a notification, which gets no answer. Batches are refused, as the
 * current MCP spec has no batching.
 */
export function handleMessage(line: string, index: DocsIndex, version: string): string | undefined {
  let message: unknown
  try {
    message = JSON.parse(line)
  } catch {
    return failure(null, -32700, 'Parse error')
  }
  if (Array.isArray(message) || !message || typeof message !== 'object')
    return failure(null, -32600, 'Invalid request')
  const { jsonrpc, id, method, params } = message as Request
  if (jsonrpc !== '2.0' || typeof method !== 'string')
    return isId(id) ? failure(id, -32600, 'Invalid request') : undefined
  if (id === undefined) return undefined
  if (!isId(id)) return failure(null, -32600, 'Invalid request id')
  return answer(id, method, params, index, version)
}
