import { resolve } from 'node:path'

/** Files assigned to this shard that Vitest did not report. */
export function missingTests(files, results) {
  const executed = new Set(results.map(({ name }) => resolve(name)))
  return files.filter((file) => !executed.has(resolve(file)))
}
