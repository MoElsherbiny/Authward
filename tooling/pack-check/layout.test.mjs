import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { consumerTypeProblems, packageOf, THIRD_PARTY, typedEntries } from './consumer-types.mjs'
import { loadProblems } from './entries.mjs'
import { authwardImports, linkDeclared, linkInto, plannedPackages, storeDir } from './layout.mjs'

let root
let app
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'authward-layout-')))
  app = join(root, 'app')
  mkdirSync(app)
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

/** Unpacks a made-up package into the store, as the pack check does with a tarball. */
function unpack(name, files, fields = {}) {
  const manifest = {
    name,
    type: 'module',
    exports: { '.': { types: './index.d.ts', default: './index.js' } },
    ...fields,
  }
  const dir = storeDir(root, name)
  mkdirSync(dir, { recursive: true })
  for (const [file, text] of Object.entries({
    'index.js': '',
    'index.d.ts': 'export {}',
    ...files,
  }))
    writeFileSync(join(dir, file), text)
  writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest))
  return manifest
}

/** Installs both packages in the app, as an app that uses both would. */
function install(...manifests) {
  const problems = manifests.flatMap((manifest) => linkDeclared(root, manifest, app))
  for (const { name } of manifests) linkInto(app, name, storeDir(root, name))
  return problems
}

const core = () =>
  unpack('@authward/core', {
    'index.js': 'export const one = 1',
    'index.d.ts': 'export declare const one: number',
  })
const USES_CORE = {
  'index.js': "export { one } from '@authward/core'",
  'index.d.ts': "export { one } from '@authward/core'",
}

describe('the isolated layout', () => {
  it('fails an import the package does not declare, even when the app installs it', () => {
    const manifests = [core(), unpack('@authward/undeclared', USES_CORE)]
    install(...manifests)

    const { problems } = loadProblems(app, manifests, {})

    expect(problems).toHaveLength(2)
    expect(problems[0]).toContain("Cannot find package '@authward/core'")
  }, 30_000)

  it('loads the same import once it is declared', () => {
    const declared = unpack('@authward/declared', USES_CORE, {
      peerDependencies: { '@authward/core': '1' },
    })
    const manifests = [core(), declared]

    expect(install(...manifests)).toEqual([])
    expect(loadProblems(app, manifests, {})).toEqual({ count: 2, problems: [] })
  }, 30_000)

  it('reports a declared package that is missing, unless it is an optional peer', () => {
    const manifest = unpack(
      '@authward/x',
      {},
      {
        peerDependencies: { 'not-there': '1', 'not-there-either': '1' },
        peerDependenciesMeta: { 'not-there-either': { optional: true } },
      },
    )

    expect(install(manifest)).toEqual(['declares not-there, which the workspace has not installed'])
  })

  it('hides an uninstalled package from an app', () => {
    core()
    const code = "await import('@authward/core')"
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: app })

    expect(run.status).not.toBe(0)
  }, 30_000)
})

describe('consumer types', () => {
  const problemsOf = (...manifests) => {
    linkInto(root, '@types/node', join(import.meta.dirname, '../../node_modules/@types/node'))
    install(...manifests)
    return consumerTypeProblems(app, manifests.flatMap(typedEntries))
  }

  it('finds an undeclared type import in both modes', () => {
    const problems = problemsOf(core(), unpack('@authward/undeclared', USES_CORE))

    expect(problems).toHaveLength(2)
    expect(problems[0]).toMatch(/^nodenext: @authward\/undeclared\/index\.d\.ts:1 Cannot find/)
    expect(problems[1]).toMatch(/^bundler: /)
  }, 120_000)

  it('finds an import without its extension, which only a bundler resolves', () => {
    const files = { 'index.d.ts': "export * from './part'", 'part.d.ts': 'export type A = 1' }

    const problems = problemsOf(unpack('@authward/extension', files))

    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatch(/^nodenext: .*explicit file extensions/)
  }, 120_000)

  it('excuses only packages on the list, never one of ours', () => {
    expect(packageOf('C:\\a\\node_modules\\@x\\y\\index.d.ts')).toBe('@x/y')
    expect(packageOf('/a/node_modules/react/index.d.ts')).toBe('react')
    expect(packageOf('/a/app/types/core.ts')).toBeUndefined()
    expect(Object.keys(THIRD_PARTY).filter((name) => name.startsWith('@authward/'))).toEqual([])
  })
})

describe('what a generated app installs and imports', () => {
  it('reads the packages from the plan `init` prints', () => {
    const output = [
      '  Install     @authward/core@1.0.0 @authward/react-ui@1.0.0-alpha.1 hono@5',
      '  Dev install @authward/cli@1.0.0',
      'Copy the screens: npx @authward/cli ui add sign-in',
    ].join('\n')

    expect(plannedPackages(output)).toEqual([
      '@authward/core',
      '@authward/react-ui',
      '@authward/cli',
    ])
  })

  it('lists each package that source code imports', () => {
    const text = `import { a } from '@authward/core'
import '@authward/ui-core/styles.css'
const b = await import("@authward/node")
// @authward/memory is only mentioned`

    expect(authwardImports([text])).toEqual([
      '@authward/core',
      '@authward/node',
      '@authward/ui-core',
    ])
  })
})
