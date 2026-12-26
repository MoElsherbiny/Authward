import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { exportEntries, loadCondition } from './index.mjs'

const node = (args, cwd) => spawnSync(process.execPath, args, { cwd, encoding: 'utf8' })

/** The import paths of the JavaScript entry points that Node.js can load by itself. */
function loadable(manifest, skips) {
  const entries = exportEntries(manifest)
  return entries
    .filter(({ subpath, condition, target }) => {
      if (!/\.m?js$/.test(target)) return false
      const conditions = entries.filter((e) => e.subpath === subpath).map((e) => e.condition)
      return condition === loadCondition(conditions)
    })
    .map(({ subpath }) => manifest.name + subpath.slice(1))
    .filter((specifier) => !skips[specifier])
}

function entryProblems(app, specifier) {
  // CommonJS apps load the same ES modules with require(), as ADR 0003 promises.
  const loads = {
    importing: ['--input-type=module', '-e', `await import(${JSON.stringify(specifier)})`],
    requiring: ['--input-type=commonjs', '-e', `require(${JSON.stringify(specifier)})`],
  }
  const problems = []
  for (const [how, args] of Object.entries(loads)) {
    const run = node(args, app)
    if (run.status === 0) continue
    const reason = (run.stderr.match(/^\w*Error.*$/m) ?? [run.stderr.trim().split('\n').pop()])[0]
    problems.push(`${specifier}: ${how} it from the packed files fails: ${reason}`)
  }
  return problems
}

function binRunProblems(app, manifest) {
  const problems = []
  for (const [name, target] of Object.entries(manifest.bin ?? {})) {
    const path = join(app, 'node_modules', manifest.name, target)
    if (!existsSync(path)) continue
    const run = node([path, '--help'], app)
    if (run.status !== 0 || run.stdout.trim().length === 0)
      problems.push(`${manifest.name} bin "${name}" failed --help (exit ${run.status})`)
  }
  return problems
}

/** Loads every entry point and runs every command from `app`, each in a fresh Node.js. */
export function loadProblems(app, manifests, skips) {
  const specifiers = manifests.flatMap((manifest) => loadable(manifest, skips))
  return {
    count: specifiers.length,
    problems: [
      ...specifiers.flatMap((specifier) => entryProblems(app, specifier)),
      ...manifests.flatMap((manifest) => binRunProblems(app, manifest)),
    ],
  }
}
