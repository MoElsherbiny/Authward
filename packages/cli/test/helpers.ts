import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CliIo } from '../src/io'

/** A terminal that records what the CLI prints and answers every question. */
export function fakeIo(
  answer = false,
): CliIo & { lines: string[]; errors: string[]; asked: string[] } {
  const lines: string[] = []
  const errors: string[] = []
  const asked: string[] = []
  return {
    cwd: join(import.meta.dirname, 'fixtures'),
    out: (line) => lines.push(line),
    err: (line) => errors.push(line),
    confirm: async (question) => {
      asked.push(question)
      return answer
    },
    lines,
    errors,
    asked,
  }
}

/** A new empty folder for files the CLI writes. */
export function tempDir(): string {
  return mkdtempSync(join(tmpdir(), 'authward-cli-'))
}
