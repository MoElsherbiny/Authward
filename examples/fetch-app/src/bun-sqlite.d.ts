/** The part of Bun's built-in SQLite driver that `sqlite.ts` uses. */
declare module 'bun:sqlite' {
  interface BunStatement {
    readonly columnNames: readonly string[]
    all(...values: unknown[]): unknown[]
    run(...values: unknown[]): { changes: number; lastInsertRowid: number | bigint }
    finalize(): void
    iterate(...values: unknown[]): IterableIterator<unknown>
  }
  export class Database {
    constructor(path: string)
    prepare(sql: string): BunStatement
    run(sql: string): void
    close(): void
  }
}
