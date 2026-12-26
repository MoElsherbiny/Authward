import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { evidenceProblems, listSourceFiles } from './evidence.mjs'

const repo = {
  exists: (path) => path === 'packages/core/src/here.ts',
  source: 'export function claimTry() {}',
}

it('finds files and names the evidence cites that are gone', () => {
  const text = [
    '| V1.1.1 | 1 | Uses `packages/ignored.ts` | Pass | `claimTry()` in `packages/core/src/here.ts` |',
    '| V1.1.2 | 1 | x | Pass | `claimNothing` in `packages/core/src/gone.ts` |',
    '| V1.1.3 | 1 | x | Pass | `packages/*/src` and `session.freshAge`, `httpOnly=true` |',
  ].join('\n')

  expect(evidenceProblems(text, repo)).toEqual([
    'V1.1.2: nothing is called claimNothing',
    'V1.1.2: no file packages/core/src/gone.ts',
    'V1.1.3: nothing is called session.freshAge',
  ])
})

it('walks source files cleanly without .git and skips build/dependency folders', () => {
  const dir = mkdtempSync(join(tmpdir(), 'authward-evidence-'))
  try {
    mkdirSync(join(dir, 'packages/core/src'), { recursive: true })
    mkdirSync(join(dir, 'packages/core/dist'), { recursive: true })
    mkdirSync(join(dir, 'packages/core/node_modules/x'), { recursive: true })
    mkdirSync(join(dir, '.github/workflows'), { recursive: true })
    writeFileSync(join(dir, 'packages/core/src/index.ts'), 'export const a = 1\n')
    writeFileSync(join(dir, 'packages/core/dist/index.js'), 'export const a = 1\n')
    writeFileSync(join(dir, 'packages/core/node_modules/x/a.js'), '')
    writeFileSync(join(dir, 'packages/core/README.md'), '# Core\n')
    writeFileSync(join(dir, '.github/workflows/ci.yml'), 'name: CI\n')

    expect(listSourceFiles(dir)).toEqual(['.github/workflows/ci.yml', 'packages/core/src/index.ts'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
