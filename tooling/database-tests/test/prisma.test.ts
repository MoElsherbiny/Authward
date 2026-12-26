import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { generatePrismaSchema } from '@authward/prisma'
import { expect, it } from 'vitest'
import { tables } from './setup'

const require = createRequire(import.meta.url)
const cli = join(dirname(require.resolve('prisma/package.json')), 'build', 'index.js')

// Prisma checks relations, native types, key columns and SQL Server's cascade rule here.
it.each(['postgresql', 'mysql', 'sqlite', 'sqlserver', 'cockroachdb'] as const)(
  'writes models for every plugin that Prisma accepts on %s',
  (provider) => {
    const dir = join(import.meta.dirname, 'generated')
    mkdirSync(dir, { recursive: true })
    const path = join(dir, `${provider}.prisma`)
    const generator = `generator client {
  provider        = "prisma-client"
  output          = "./${provider}"
  previewFeatures = ["partialIndexes"]
}
`
    writeFileSync(
      path,
      `${generator}\ndatasource db {\n  provider = "${provider}"\n}\n\n${generatePrismaSchema(tables, { provider })}`,
    )

    const output = execFileSync(process.execPath, [cli, 'validate', '--schema', path], {
      encoding: 'utf8',
      env: { ...process.env, PRISMA_HIDE_UPDATE_MESSAGE: '1' },
    })

    expect(output).toContain('is valid')
  },
)
