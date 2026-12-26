import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const root = new URL('../../', import.meta.url)
it('publishes the verified archives without running the build under OIDC', () => {
  const workflow = readFileSync(new URL('.github/workflows/release.yml', root), 'utf8')
  const [checkJob, publish] = workflow.split('\n  publish:')
  expect(checkJob).toContain('.access == "public"')
  expect(checkJob).toContain('(.private // false) == false')
  expect(publish).toContain('sha512sum --check')
  expect(publish).not.toMatch(/pnpm (?:install|pack|build)/)
  expect(publish).toContain('dist.integrity --json --prefer-online')
  expect(publish).toContain('Invalid numeric npm dist-tag')
  expect(publish).toContain('id-token: write')
  expect(publish).toContain('environment: npm')
  expect(workflow).toContain('AUTHWARD_RELEASE_DIR')
  // Tools outside the lockfile never run in the job that holds the archives.
  expect(workflow.split('\n  sbom:')[0]).not.toMatch(/npx /)
})

it('bootstraps idempotently, safely on Windows, and trusts only @authward/* packages', async () => {
  const { collectBootstrapManifests, lookupExisting, npmSpawnSpec, trustCommands } = await import(
    '../release/bootstrap.mjs'
  )
  const manifests = collectBootstrapManifests(fileURLToPath(new URL('packages/', root)))
  expect(manifests.some((item) => item.name === '@authward/core')).toBe(true)
  expect(manifests.some((item) => item.name === 'authward' && item.reservationOnly)).toBe(true)

  const commands = trustCommands(manifests)
  expect(commands.every((line) => line.includes(' @authward/'))).toBe(true)
  expect(commands.some((line) => line.includes(' authward '))).toBe(false)
  // npm refuses to create a trusted publisher without a permission.
  expect(commands.every((line) => line.includes(' --allow-publish '))).toBe(true)

  const winSpec = npmSpawnSpec(
    ['publish', '--tag', 'bootstrap'],
    'C:\\Users\\With Space\\tmp',
    'win32',
  )
  expect(winSpec.command).toBe('cmd.exe')
  expect(winSpec.args.slice(0, 4)).toEqual(['/d', '/s', '/c', 'npm'])
  expect(winSpec.cwd).toBe('C:\\Users\\With Space\\tmp')

  const posixSpec = npmSpawnSpec(['publish', '--tag', 'bootstrap'], '/tmp/with space', 'linux')
  expect(posixSpec).toEqual({
    command: 'npm',
    args: ['publish', '--tag', 'bootstrap'],
    cwd: '/tmp/with space',
  })

  expect(
    lookupExisting('@authward/core', () => ({ status: 0, stdout: '1.0.0\n', stderr: '' })),
  ).toEqual({
    exists: true,
    version: '1.0.0',
  })
  expect(
    lookupExisting('@authward/core', () => ({
      status: 1,
      stdout: '',
      stderr: 'npm error code E404',
    })),
  ).toEqual({ exists: false })
  expect(() =>
    lookupExisting('@authward/core', () => ({
      status: 1,
      stdout: '',
      stderr: 'E500 registry down',
    })),
  ).toThrow(/Could not check @authward\/core/)
})
it('accepts a release without changesets, and still asks every other change for one', async () => {
  const { isRelease } = await import('../ci/changeset-status.mjs')
  expect(isRelease('0.0.0', '1.0.0', [])).toBe(true)
  expect(isRelease('1.0.0', '1.0.0', [])).toBe(false)
  expect(isRelease('1.0.0', '1.1.0', ['left-over.md'])).toBe(false)
  for (const file of ['.circleci/config.yml', '.github/workflows/ci.yml'])
    expect(readFileSync(new URL(file, root), 'utf8')).toContain('tooling/ci/changeset-status.mjs')
})
it('checks that every version it published resolves, before it says the release is done', () => {
  const workflow = readFileSync(new URL('.github/workflows/release.yml', root), 'utf8')
  const publish = workflow.split('\n  publish:')[1]
  const check = publish.indexOf('Every published version resolves on npm')
  expect(check).toBeGreaterThan(publish.indexOf('npm publish'))
  expect(check).toBeLessThan(publish.indexOf('Print the tag command'))
  // The release tools are in git: `release/` in .gitignore once hid the whole folder.
  expect(readFileSync(new URL('.gitignore', root), 'utf8')).not.toMatch(/^release\/$/m)
})
it('applies all four coverage floors independently to each workspace package', async () => {
  const { default: config } = await import('../../vitest.config.ts')
  const thresholds = config.test.coverage.thresholds
  for (const name of readdirSync(fileURLToPath(new URL('packages/', root)))) {
    const min = ['core', 'jwt', 'passkey', 'saml'].includes(name) ? 90 : 80
    const rule = Object.entries(thresholds).find(([key]) =>
      key.startsWith(`packages/${name}/src/`),
    )?.[1]
    for (const metric of ['branches', 'functions', 'lines', 'statements'])
      expect(rule?.[metric], `${name} ${metric}`).toBeGreaterThanOrEqual(min)
  }
})

it('checks the executed test inventory on each nonempty CircleCI shard', async () => {
  const { missingTests } = await import('../ci/test-inventory.mjs')
  expect(
    missingTests(
      ['packages/example/test/a.test.ts', 'packages/example/test/b.test.ts'],
      [{ name: `${process.cwd()}/packages/example/test/a.test.ts` }],
    ),
  ).toEqual(['packages/example/test/b.test.ts'])
  expect(missingTests([], [])).toEqual([])
  const ci = readFileSync(new URL('.circleci/config.yml', root), 'utf8')
  expect(ci).not.toContain('--passWithNoTests')
  expect(ci).toContain('test-shard.mjs')
  const coverage = ci.split('\n  coverage:')[1].split('\n  e2e:')[0]
  expect(coverage).toContain('mongo-replica.mjs')
  expect(coverage).toContain('--no-file-parallelism')
  const github = readFileSync(new URL('.github/workflows/ci.yml', root), 'utf8')
  expect(github.split('\n  databases:')[1].split('\n  security:')[0]).toContain(
    'pnpm test:coverage',
  )
})
