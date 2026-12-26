import {
  type ExpectStatic,
  JestAsymmetricMatchers,
  JestChaiExpect,
  JestExtend,
} from '@vitest/expect'
import * as chai from 'chai'

// Stands in for `vitest` inside workerd, so the shared suites run there unchanged. Vitest needs
// Node.js for its own runner, but its matchers are a plain library. This keeps the cases the
// suites declare and runs them in order, as Vitest does.

type Body = (context: { skip: (reason?: string) => void }) => unknown
type Hook = () => unknown

/** One case and how it went. */
export interface CaseResult {
  readonly name: string
  readonly status: 'passed' | 'failed' | 'skipped'
  readonly error?: string
}

class Skip extends Error {}

let cases: { name: string; body: Body }[] = []
let hooks: Record<'beforeAll' | 'beforeEach' | 'afterEach' | 'afterAll', Hook[]>
clear()

function clear(): void {
  cases = []
  hooks = { beforeAll: [], beforeEach: [], afterEach: [], afterAll: [] }
}

export const describe = (_name: string, declare: () => void): void => declare()
const add = (name: string, body: Body): void => void cases.push({ name, body })
/** `%s` in the name stands for the row, or for its first cell, as in Vitest. */
const each =
  (rows: readonly unknown[]) =>
  (name: string, body: (...cells: unknown[]) => unknown): void => {
    for (const row of rows) {
      const cells = Array.isArray(row) ? row : [row]
      add(name.replace('%s', String(cells[0])), () => body(...cells))
    }
  }
export const it = Object.assign(add, { each })
export const beforeAll = (hook: Hook): void => void hooks.beforeAll.push(hook)
export const beforeEach = (hook: Hook): void => void hooks.beforeEach.push(hook)
export const afterEach = (hook: Hook): void => void hooks.afterEach.push(hook)
export const afterAll = (hook: Hook): void => void hooks.afterAll.push(hook)

chai.use(JestExtend)
chai.use(JestChaiExpect)
chai.use(JestAsymmetricMatchers)
export const expect = chai.expect as unknown as ExpectStatic

const RealDate = Date
/** The clock calls the session renewal cases make. */
export const vi = {
  useFakeTimers: (): void => {},
  setSystemTime: (now: number): void => {
    const ahead = now - RealDate.now()
    globalThis.Date = class extends RealDate {
      constructor(...args: []) {
        super(...(args.length > 0 ? args : ([RealDate.now() + ahead] as unknown as [])))
      }
      static override now = (): number => RealDate.now() + ahead
    } as DateConstructor
  },
  useRealTimers: (): void => {
    globalThis.Date = RealDate
  },
}

const runAll = async (list: readonly Hook[]): Promise<void> => {
  for (const hook of list) await hook()
}

async function runCase(name: string, body: Body): Promise<CaseResult> {
  try {
    await runAll(hooks.beforeEach)
    await body({
      skip: () => {
        throw new Skip()
      },
    })
    await runAll(hooks.afterEach)
    return { name, status: 'passed' }
  } catch (error) {
    if (error instanceof Skip) return { name, status: 'skipped' }
    return { name, status: 'failed', error: String(error) }
  }
}

/** Declares one suite and runs its cases. */
export async function runSuite(declare: () => void): Promise<CaseResult[]> {
  clear()
  declare()
  await runAll(hooks.beforeAll)
  const results: CaseResult[] = []
  for (const { name, body } of cases) results.push(await runCase(name, body))
  await runAll(hooks.afterAll)
  return results
}
