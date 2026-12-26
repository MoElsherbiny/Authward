import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { listMarkdownFiles } from './files.mjs'
import { anchorsOf, brokenLinks, hygieneProblems, orphanDocs } from './index.mjs'

const REPO = 'https://github.com/MoElsherbiny/Authward/blob/main'

/** The broken links of a repository made of these Markdown files, plus files without text. */
const check = (files, others = []) =>
  brokenLinks(new Map(Object.entries(files)), (path) => path in files || others.includes(path))

describe('anchorsOf', () => {
  it('names headings the way GitHub does', () => {
    const text = '# Set up `auth.api`\n\n## CI/CD & _more_\n\n## 1. First, this!\n'
    expect([...anchorsOf(text)]).toEqual(['set-up-authapi', 'cicd--more', '1-first-this'])
  })

  it('numbers a repeated heading', () => {
    expect([...anchorsOf('## Options\n\n## Options\n')]).toEqual(['options', 'options-1'])
  })

  it('knows anchors written as HTML', () => {
    expect(anchorsOf('<a id="rate-limited"></a>').has('rate-limited')).toBe(true)
  })

  it('takes a comment inside a code block for what it is', () => {
    expect(anchorsOf('```bash\n# Install\n```\n').size).toBe(0)
  })
})

describe('brokenLinks', () => {
  it('accepts files, folders and headings that exist', () => {
    const text = '[a](docs/a.md#one) [b](packages) [c](#here) [d](https://example.com/x)\n\n# Here'
    expect(check({ 'README.md': text, 'docs/a.md': '# One' }, ['packages'])).toEqual([])
  })

  it('reports a missing file, with the line it is on', () => {
    expect(check({ 'docs/a.md': '# A\n\n[b](../b.md)' })).toEqual([
      { file: 'docs/a.md', line: 3, link: '../b.md', reason: 'no such file' },
    ])
  })

  it('reports a missing heading', () => {
    const broken = check({ 'a.md': '[b](b.md#two)', 'b.md': '# One' })
    expect(broken).toEqual([{ file: 'a.md', line: 1, link: 'b.md#two', reason: 'no such heading' }])
  })

  it('checks full links to this repository too', () => {
    const text = `[a](${REPO}/a.md) [b](${REPO}/gone.md) [c](https://github.com/MoElsherbiny/Authward#gone)`
    const links = check({ 'a.md': text, 'README.md': '# Status' }).map(({ link }) => link)
    expect(links).toEqual([`${REPO}/gone.md`, 'https://github.com/MoElsherbiny/Authward#gone'])
  })

  it('refuses a link that leaves the repository', () => {
    expect(check({ 'a.md': '[x](../secret.md)' })).toHaveLength(1)
  })

  it('ignores links in code', () => {
    expect(check({ 'a.md': '`[x](y.md)`\n\n```md\n[x](y.md)\n```' })).toEqual([])
  })
})

describe('hygieneProblems', () => {
  it('flags legacy Auth-Guard references and draft planning markers in public docs', () => {
    const files = new Map([
      [
        'README.md',
        'See https://auth-guard.buildwithsherbo.com\n\nPhase 2 plan\n\n```ts\n// TODO: keep code comments\n```\n',
      ],
      ['docs/guide.md', 'Clone MoElsherbiny/Auth-Guard or auth-guard-site.\nTBD later.'],
      ['CHANGELOG.md', 'Moved from Auth-Guard. TODO: nothing checked here.'],
      ['packages/core/skill/SKILL.md', 'Ignored generated skill Auth-Guard TODO.'],
    ])

    expect(hygieneProblems(files)).toEqual([
      {
        file: 'README.md',
        line: 1,
        match: 'auth-guard.buildwithsherbo.com',
        reason: 'legacy Auth-Guard reference',
      },
      { file: 'README.md', line: 3, match: 'Phase 2', reason: 'draft planning marker' },
      {
        file: 'docs/guide.md',
        line: 1,
        match: 'Auth-Guard',
        reason: 'legacy Auth-Guard reference',
      },
      {
        file: 'docs/guide.md',
        line: 1,
        match: 'auth-guard-site',
        reason: 'legacy Auth-Guard reference',
      },
      { file: 'docs/guide.md', line: 2, match: 'TBD', reason: 'draft planning marker' },
    ])
  })
})

describe('orphanDocs', () => {
  it('detects docs pages unreachable from docs/README.md and accepts linked trees', () => {
    const files = new Map([
      ['docs/README.md', '[Start](start.md) and [ADRs](adr)'],
      ['docs/start.md', '[Next](guides/next.md)'],
      ['docs/guides/next.md', '# Next'],
      ['docs/adr/README.md', '[0001](0001.md)'],
      ['docs/adr/0001.md', '# ADR'],
      ['docs/guides/orphan.md', '# Orphan'],
    ])

    expect(orphanDocs(files)).toEqual(['docs/guides/orphan.md'])
  })

  it('returns empty when docs/README.md is not present', () => {
    expect(orphanDocs(new Map([['README.md', '# Hi']]))).toEqual([])
  })
})

describe('listMarkdownFiles', () => {
  it('falls back to a filesystem walk when .git is absent and skips ignored folders', () => {
    const dir = mkdtempSync(join(tmpdir(), 'authward-links-'))
    try {
      mkdirSync(join(dir, 'docs'), { recursive: true })
      mkdirSync(join(dir, 'node_modules/pkg'), { recursive: true })
      mkdirSync(join(dir, 'dist'), { recursive: true })
      mkdirSync(join(dir, '.next'), { recursive: true })
      writeFileSync(join(dir, 'README.md'), '# Root\n')
      writeFileSync(join(dir, 'docs/guide.md'), '# Guide\n')
      writeFileSync(join(dir, 'node_modules/pkg/README.md'), '# Skip\n')
      writeFileSync(join(dir, 'dist/README.md'), '# Skip\n')
      writeFileSync(join(dir, '.next/README.md'), '# Skip\n')

      expect(listMarkdownFiles(dir)).toEqual(['README.md', 'docs/guide.md'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
