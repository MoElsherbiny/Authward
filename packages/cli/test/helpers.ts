import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll } from 'vitest'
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

const folders: string[] = []
afterAll(() => {
  for (const folder of folders.splice(0)) {
    try {
      rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
    } catch {
      // Windows keeps a folder while a database in it is still closing. That must not fail a test.
    }
  }
})

/** A new empty folder for files the CLI writes. It is removed after the test file. */
export function tempDir(): string {
  const folder = mkdtempSync(join(tmpdir(), 'authward-cli-'))
  folders.push(folder)
  return folder
}
