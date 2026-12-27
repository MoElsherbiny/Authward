const DETECTED = new Set(['Killed', 'Timeout'])
const MISSED = new Set(['Survived', 'NoCoverage'])
// Stryker leaves these out of the score too.
const LEFT_OUT = new Set(['Ignored', 'CompileError', 'RuntimeError'])

/** The files that shard `index` of `total` mutates. Heavy files are spread out first. */
export function shardOf(files, index, total) {
  const shards = Array.from({ length: total }, () => ({ weight: 0, paths: [] }))
  const heaviestFirst = files.toSorted((a, b) => b.weight - a.weight || (a.path < b.path ? -1 : 1))
  for (const { path, weight } of heaviestFirst) {
    const lightest = shards.reduce((least, shard) => (shard.weight < least.weight ? shard : least))
    lightest.paths.push(path)
    lightest.weight += weight
  }
  return shards[index].paths
}

/** One mutation score for the reports of all shards, counted the way Stryker counts it. */
export function scoreOf(reports) {
  const statuses = reports.flatMap(({ files }) =>
    Object.values(files).flatMap(({ mutants }) => mutants.map(({ status }) => status)),
  )
  const unknown = statuses.find((s) => !DETECTED.has(s) && !MISSED.has(s) && !LEFT_OUT.has(s))
  if (unknown) throw new Error(`A mutant has the status ${unknown}, so the run is incomplete.`)
  const detected = statuses.filter((status) => DETECTED.has(status)).length
  const valid = detected + statuses.filter((status) => MISSED.has(status)).length
  if (valid === 0) throw new Error('No mutants were tested.')
  return { detected, valid, score: (detected / valid) * 100 }
}
