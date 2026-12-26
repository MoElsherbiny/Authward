import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { SKILLS } from './packages.mjs'
import { buildSkill, stripReadmeSections, unlink } from './sync.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..')

describe('unlink', () => {
  it('replaces relative markdown links with plain text and keeps HTTPS links', () => {
    // Arrange
    const input =
      'See [guide](../../docs/api/core.md) and [site](https://authward.buildwithsherbo.com/docs).'

    // Act
    const output = unlink(input)

    // Assert
    expect(output).toBe('See guide and [site](https://authward.buildwithsherbo.com/docs).')
  })
})

describe('stripReadmeSections', () => {
  it('strips status banners, Documentation, and License sections while keeping body sections', () => {
    const input = [
      '# @authward/demo',
      '',
      '> Status: pre-release',
      '',
      '## Install',
      '',
      'Run `pnpm add @authward/demo`.',
      '',
      '## Documentation',
      '',
      '- [Docs](https://authward.buildwithsherbo.com/docs)',
      '',
      '## Security',
      '',
      'Keep secrets out of logs.',
      '',
      '## License',
      '',
      'MIT',
      '',
    ].join('\n')

    expect(stripReadmeSections(input)).toBe(
      [
        '# @authward/demo',
        '',
        '## Install',
        '',
        'Run `pnpm add @authward/demo`.',
        '',
        '## Security',
        '',
        'Keep secrets out of logs.',
      ].join('\n'),
    )
  })
})

describe('SKILLS catalog', () => {
  it.each(Object.keys(SKILLS))('writes front matter for %s that a YAML parser accepts', (name) => {
    const text = readFileSync(join(ROOT, 'packages', name, 'skill/SKILL.md'), 'utf8')
    const front = parse(text.split(/^---$/m)[1])
    expect(front.name).toMatch(/^[a-z0-9-]+$/)
    expect(front.description.length).toBeGreaterThan(20)
  })

  it('covers every publishable package except test-utils', () => {
    const packages = readdirSync(join(ROOT, 'packages'))
      .filter((name) => name !== 'test-utils')
      .sort()
    expect(Object.keys(SKILLS).sort()).toEqual(packages)
  })

  it('points every ref at an existing docs/api markdown file', () => {
    const missing = []
    for (const [pkg, entry] of Object.entries(SKILLS)) {
      for (const ref of entry.refs) {
        const path = join(ROOT, 'docs/api', `${ref}.md`)
        if (!existsSync(path)) missing.push(`${pkg} -> docs/api/${ref}.md`)
      }
    }
    expect(missing).toEqual([])
  })

  it('includes runtimes for core and sso-setup for plugins', () => {
    expect(SKILLS.core.refs).toContain('runtimes')
    expect(SKILLS.plugins.refs).toContain('sso-setup')
  })

  it('documents CLI upgrade, reseal, and mcp and uses scoped CLI commands everywhere', () => {
    expect(SKILLS.cli.when).toContain('upgrade')
    expect(SKILLS.cli.when).toContain('reseal')
    expect(SKILLS.cli.when).toContain('mcp')
    for (const [pkg, entry] of Object.entries(SKILLS)) {
      expect(entry.when, pkg).not.toMatch(
        /\bauthward\s+(?:command|init|generate|migrate|doctor|secret|reseal|upgrade|ui|skills|mcp)\b/,
      )
    }
  })
})

describe('buildSkill', () => {
  it('generates frontmatter, scoped CLI rule, canonical docs URL, and stripped README body', () => {
    // Act
    const files = buildSkill('core')

    // Assert
    expect(files['SKILL.md']).toContain('name: authward-core')
    expect(files['SKILL.md']).toContain('npx @authward/cli generate')
    expect(files['SKILL.md']).toContain('https://authward.buildwithsherbo.com/docs')
    expect(files['SKILL.md']).not.toContain('auth-guard.buildwithsherbo.com')
    expect(files['SKILL.md']).not.toContain('npx authward')
    expect(files['SKILL.md']).not.toMatch(/^## Documentation$/m)
    expect(files['SKILL.md']).not.toMatch(/^## License$/m)
    expect(files['SKILL.md']).toContain('- references/runtimes.md')
    expect(files['references/runtimes.md']).toBeTruthy()
  })
})
