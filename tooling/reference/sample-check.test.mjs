import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { sampleBlocks, uniqueBlocks } from './sample-blocks.mjs'
import { checkSamples } from './sample-check.mjs'

const ROOT = join(fileURLToPath(import.meta.url), '../../..')

const fence = (code, lang = 'ts') => `Text.\n\n\`\`\`${lang}\n${code}\n\`\`\`\n`

/** Samples that must compile, by file name. */
const GOOD = {
  'whole.md': fence(`import { createAuth } from '@authward/core'
import { memoryAdapter } from '@authward/memory'

export const auth = createAuth({
  database: memoryAdapter(),
  emailAndPassword: { enabled: true },
})
const session = await auth.api.getSession({ headers: new Headers() })
session?.user.email.toUpperCase()`),
  'prelude.md': fence(`const { data, error } = await authClient.signIn.email({ email, password })
if (error) showMessage(error.message)
await auth.api.banUser({ body: { userId }, headers: request.headers })
return new Response(null, { status: 204 })`),
  'partial.md': fence('createAuth({ plugins: [twoFactor({ issuer: "Acme" })] })'),
  'page.md':
    fence("const hello = createEndpoint('/hello', { method: 'GET' }, () => ({ hi: true }))") +
    fence(`const auth = createAuth({ plugins: [{ id: 'hello', endpoints: { hello } }] })
const { hi } = await auth.api.hello()`),
  'app.md': fence(`import { auth } from '@/lib/auth'
import { db } from './db'
app.get('/me', async (c) => c.json(await auth.api.getSession({ headers: c.req.headers })))
await db.users.find()`),
}

/** Samples that must fail, with the message each one must give. */
const BAD = {
  'option.md': ['createAuth({ emailAndPasword: { enabled: true } })', "'emailAndPasword' does not"],
  'nested.md': ['createAuth({ session: { expiresIn: "1h" } })', "'string' is not assignable"],
  'plugin.md': ['twoFactor({ isuer: "Acme" })', "'isuer' does not exist"],
  'argument.md': ['await auth.api.getSession({ header: request.headers })', 'No overload matches'],
  'endpoint.md': ['await auth.api.nope()', "'nope' does not exist"],
  'method.md': ['await authClient.signIn.emial({ email, password })', "'emial' does not exist"],
  'export.md': ["import { nope } from '@authward/core'", "no exported member 'nope'"],
  'entry.md': ["import { x } from '@authward/nope'", "Cannot find module '@authward/nope'"],
  'package.md': ["import x from 'left-padd'", "Cannot find module 'left-padd'"],
  'result.md': [
    'const s = await auth.api.getSession({ headers: request.headers })\ns.user',
    "'s' is possibly 'null'",
  ],
  'untyped.md': ['const double = (x) => x * 2', "Parameter 'x' implicitly has an 'any' type"],
  'syntax.md': ['session: { bearer: true }, plugins: []', 'expected'],
}

describe('checkSamples', () => {
  let result

  beforeAll(() => {
    // One program for every case: starting TypeScript is what takes the time.
    const files = [
      ...Object.entries(GOOD).map(([file, text]) => ({ file, text })),
      ...Object.entries(BAD).map(([file, [code]]) => ({ file, text: fence(code) })),
      { file: 'bare.md', text: `<!-- sample: fragment -->\n\n${fence('{ ..., }').slice(7)}` },
      { file: 'why.md', text: `<!-- sample: fragment (shape) -->\n${fence('{ ..., }').slice(7)}` },
    ]
    result = checkSamples(ROOT, files)
  }, 120_000)

  const problemsOf = (file) => result.problems.filter((line) => line.startsWith(`${file}:`))

  it.each(Object.keys(GOOD))('passes %s', (file) => {
    expect(problemsOf(file)).toEqual([])
  })

  it.each(Object.entries(BAD))('refuses %s', (file, [, message]) => {
    expect(problemsOf(file).join('\n')).toContain(message)
  })

  it('names the Markdown line of a mistake', () => {
    expect(problemsOf('result.md')[0]).toMatch(/^result\.md:5: TS18047 /)
  })

  it('skips a fragment, and asks for a reason when it has none', () => {
    expect(problemsOf('why.md')).toEqual([])
    expect(problemsOf('bare.md')).toEqual(['bare.md:4: a fragment needs a reason in parentheses'])
    expect(result.fragments.map((block) => block.reason)).toEqual(['', 'shape'])
  })

  it('has a prelude without mistakes of its own', () => {
    expect(result.problems.filter((line) => line.includes('/samples/'))).toEqual([])
  })
})

describe('sampleBlocks', () => {
  it('reads ts and tsx blocks, indented ones too, and leaves other languages out', () => {
    // Arrange
    const text = [
      '- Item:',
      '',
      '  ```tsx',
      '  <A />',
      '    b',
      '  ```',
      '```sh',
      'ls',
      '```',
    ].join('\n')
    // Act
    const blocks = sampleBlocks('docs/x.md', text)
    // Assert
    expect(blocks).toEqual([
      { file: 'docs/x.md', line: 4, tsx: true, code: '<A />\n  b', fragment: false, reason: '' },
    ])
  })

  it('reads a sample that a skill repeats once, from its source', () => {
    // Arrange
    const skill = { file: 'packages/core/skill/SKILL.md', text: fence('a()') + fence('b()') }
    const readme = { file: 'packages/core/README.md', text: fence('a()') }
    // Act
    const blocks = uniqueBlocks([skill, readme])
    // Assert
    expect(blocks.map(({ file, code }) => [file, code])).toEqual([
      ['packages/core/README.md', 'a()'],
      ['packages/core/skill/SKILL.md', 'b()'],
    ])
  })
})
