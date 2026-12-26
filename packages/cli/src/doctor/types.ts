import type { AuthOptions } from '@authward/core'

/** How serious a finding is. Only `error` makes `doctor` exit with 1. */
export type Level = 'ok' | 'info' | 'warn' | 'error'

/** One thing `doctor` checked, and what it found. */
export interface Finding {
  readonly level: Level
  readonly message: string
}

/** The options as written in your auth file. Every field may be missing. */
export type RawOptions = Partial<AuthOptions> & Readonly<Record<string, unknown>>

/** The environment `doctor` reads, after `.env.local` and `.env` are loaded. */
export type Env = Readonly<Record<string, string | undefined>>

export const ok = (message: string): Finding => ({ level: 'ok', message })
export const info = (message: string): Finding => ({ level: 'info', message })
export const warn = (message: string): Finding => ({ level: 'warn', message })
export const error = (message: string): Finding => ({ level: 'error', message })
