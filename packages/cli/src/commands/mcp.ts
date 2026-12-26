import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Readable, Writable } from 'node:stream'
import { detectProject } from '../init/detect'
import { findPackage, installedAuthwardPackages } from '../init/skills'
import { CliError, type CliIo } from '../io'
import { loadDocs } from '../mcp/docs-index'
import { serveDocs } from '../mcp/server'

/** The streams the server talks over. Tests pass their own. */
export interface McpStreams {
  readonly input: Readable
  readonly output: Writable
}

function coreVersion(cwd: string): string {
  const pkg = findPackage(cwd, '@authward/core')
  if (!pkg) return '0.0.0'
  try {
    const manifest = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8')) as {
      version?: unknown
    }
    return typeof manifest.version === 'string'
      ? manifest.version.replace(/[^\w.+-]/g, '')
      : '0.0.0'
  } catch {
    return '0.0.0'
  }
}

/**
 * `authward mcp` runs a read-only MCP server over stdio that serves the docs shipped in
 * this project's installed Authward packages, so AI tools read docs that match the
 * versions you use. It opens no port, reads only those packages' `skill` folders, and
 * writes nothing.
 */
export async function mcpCommand(
  args: readonly string[],
  io: CliIo,
  streams: McpStreams = { input: process.stdin, output: process.stdout },
): Promise<number> {
  if (args.length > 0) throw new CliError('`authward mcp` takes no arguments.')
  const packages = installedAuthwardPackages(new Set(detectProject(io.cwd).dependencies.keys()))
  const index = loadDocs(io.cwd, packages)
  io.err(`Authward docs MCP server: ${index.pages.length} pages from ${packages.length} packages.`)
  await serveDocs(index, coreVersion(io.cwd), streams.input, streams.output)
  return 0
}
