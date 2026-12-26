import type { TableDefinition } from '@authward/core'
import { modelName } from '@authward/prisma'

/** The kinds of schema the CLI writes. */
export type Target = 'drizzle' | 'prisma' | 'sql'

// Formatters change spaces, quotes, semicolons and trailing commas, and none of them matter.
const plain = (text: string): string =>
  text
    .replace(/["`]/g, "'")
    .replace(/[\s;]/g, '')
    .replace(/,(?=[)\]}])/g, '')

const START: Readonly<Record<Target, RegExp>> = {
  drizzle: /^(?=export const )/m,
  prisma: /^(?=model )/m,
  sql: /^(?=create |alter )/im,
}

const blocksOf = (target: Target, text: string): string[] => text.split(START[target])

function isBlockOf(target: Target, block: string, table: string): boolean {
  if (target === 'drizzle')
    return new RegExp(`(Table|table)\\(\\s*['"\`]${table}['"\`]`).test(block)
  if (target === 'prisma')
    return (
      block.includes(`@@map("${table}")`) ||
      (!block.includes('@@map(') && block.startsWith(`model ${modelName(table)} `))
    )
  return new RegExp(`create table ["\`]${table}["\`]`, 'i').test(block)
}

/** The parts of a written block that must all be in the file: columns, keys and defaults. */
function partsOf(block: string): string[] {
  return block
    .split('\n')
    .slice(1)
    .map((line) => line.trim())
    .filter(
      (line) => /[a-z]/i.test(line) && !line.startsWith('(table)') && !/^'[^']*',$/.test(line),
    )
}

function hasPart(target: Target, block: string, part: string): boolean {
  const wanted = plain(part).replace(/,$/, '')
  if (target === 'prisma') return block.split('\n').some((line) => plain(line) === wanted)
  const text = plain(block)
  for (let at = text.indexOf(wanted); at >= 0; at = text.indexOf(wanted, at + 1))
    if (/^([,)\]}]|$)/.test(text.slice(at + wanted.length))) return true
  return false
}

/**
 * What a schema file lacks, compared with the one the CLI would write now. Your own tables,
 * relations and extra columns in the file are fine.
 */
export function schemaDrift(
  target: Target,
  tables: readonly TableDefinition[],
  expected: string,
  actual: string,
): string[] {
  if (target === 'sql') {
    const text = plain(actual)
    return expected
      .split('\n')
      .filter((statement) => statement.trim() && !text.includes(plain(statement)))
      .map((statement) => `missing: ${statement}`)
  }
  const wanted = blocksOf(target, expected)
  const found = blocksOf(target, actual)
  return tables.flatMap(({ name }) => {
    const block = wanted.find((item) => isBlockOf(target, item, name)) ?? ''
    const written = found.find((item) => isBlockOf(target, item, name))
    if (written === undefined) return [`the table "${name}" is missing`]
    return partsOf(block)
      .filter((part) => !hasPart(target, written, part))
      .map((part) => `the table "${name}" needs: ${part.replace(/,$/, '')}`)
  })
}

/**
 * Required columns without a default that the file does not have yet, in tables it does have.
 * Your migration tool adds them as NOT NULL, which fails while the table has rows.
 */
export function riskyColumns(
  target: Target,
  tables: readonly TableDefinition[],
  actual: string,
): string[] {
  if (target === 'sql') return []
  const found = blocksOf(target, actual)
  return tables.flatMap((table) => {
    const block = found.find((item) => isBlockOf(target, item, table.name))
    if (!block) return []
    const has = (name: string) =>
      (target === 'prisma'
        ? new RegExp(`^\\s*${name}\\s`, 'm')
        : new RegExp(`\\(\\s*['"\`]${name}['"\`]`)
      ).test(block)
    return table.columns
      .filter((column) => column.required && column.defaultValue === undefined && !has(column.name))
      .map((column) => `${table.name}.${column.name}`)
  })
}
