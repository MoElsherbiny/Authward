import type { Choice, CliIo } from '../io'

/** Raised when the person cancels a question, so `init` stops without changing anything. */
export class Cancelled extends Error {}

/** The questions `init` can ask a person at a terminal. */
export interface Asker {
  select<T extends string>(question: string, choices: readonly Choice<T>[], initial: T): Promise<T>
  ask(question: string, initial: boolean): Promise<boolean>
}

/** Wraps the terminal's prompts, or `undefined` when nobody can answer. */
export function asker(io: CliIo): Asker | undefined {
  const { select, ask } = io
  if (io.interactive !== true || !select || !ask) return undefined
  return {
    async select(question, choices, initial) {
      const value = await select(question, choices, initial)
      if (value === undefined) throw new Cancelled()
      return value
    },
    async ask(question, initial) {
      const value = await ask(question, initial)
      if (value === undefined) throw new Cancelled()
      return value
    },
  }
}
