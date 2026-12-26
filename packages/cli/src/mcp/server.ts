import { createInterface } from 'node:readline'
import type { Readable, Writable } from 'node:stream'
import type { DocsIndex } from './docs-index'
import { handleMessage } from './protocol'

/** The longest line the server reads. Requests are small, so anything longer is refused. */
const MAX_LINE = 64 * 1024

/**
 * Serves the docs over stdio: one JSON-RPC message per line in, one per line out.
 * Nothing else is written to `output`, so logs must go to stderr. Resolves when the
 * input closes.
 */
export function serveDocs(
  index: DocsIndex,
  version: string,
  input: Readable,
  output: Writable,
): Promise<void> {
  const lines = createInterface({ input, crlfDelay: Number.POSITIVE_INFINITY })
  lines.on('line', (line) => {
    if (line.trim() === '') return
    const answer =
      line.length > MAX_LINE
        ? JSON.stringify({
            jsonrpc: '2.0',
            id: null,
            error: { code: -32600, message: 'Request too large' },
          })
        : handleMessage(line, index, version)
    if (answer !== undefined) output.write(`${answer}\n`)
  })
  return new Promise((resolve) => lines.once('close', () => resolve()))
}
