import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { reloads } from './env-code'
import type { Framework } from './options'

/** Where a project keeps its code, and how its files import each other. */
export interface Layout {
  /** True when the project has a `src` folder. */
  readonly src: boolean
  /** True when Next.js reads its routes from `src`. It ignores `src/app` next to a root `app`. */
  readonly nextSrc: boolean
  /** True for a Next.js project with only the Pages Router. */
  readonly pagesOnly: boolean
  /** The ending Node.js needs on imports of your own files: `.ts`, `.js` or nothing. */
  readonly suffix: string
  /** True when a Wrangler config exists. */
  readonly wrangler: boolean
}

function importSuffix(cwd: string): string {
  const path = join(cwd, 'tsconfig.json')
  // With no tsconfig, Node.js runs the TypeScript files itself and needs the real file name.
  if (!existsSync(path)) return '.ts'
  const text = readFileSync(path, 'utf8')
  if (/"(allowImportingTsExtensions|rewriteRelativeImportExtensions)"\s*:\s*true/.test(text))
    return '.ts'
  return /"module(Resolution)?"\s*:\s*"node(next|\d+)"/i.test(text) ? '.js' : ''
}

/** Reads the folders and tsconfig.json that decide where files go. */
export function readLayout(cwd: string): Layout {
  const has = (path: string): boolean => existsSync(join(cwd, path))
  const rootRoutes = has('app') || has('pages')
  const srcRoutes = has('src/app') || has('src/pages')
  return {
    src: has('src'),
    nextSrc: has('src') && (srcRoutes || !rootRoutes),
    pagesOnly: !has('app') && !has('src/app') && (has('pages') || has('src/pages')),
    suffix: importSuffix(cwd),
    wrangler: ['wrangler.jsonc', 'wrangler.json', 'wrangler.toml'].some(has),
  }
}

/** True when the server files of this framework go under `src`. */
export function usesSrc(layout: Layout, framework: Framework): boolean {
  return framework === 'next' ? layout.nextSrc : layout.src
}

/** The import ending for this framework. Bundlers take none; Node.js needs the full name. */
export function suffixFor(layout: Layout, framework: Framework): string {
  return reloads(framework) || framework === 'cloudflare' ? '' : layout.suffix
}
