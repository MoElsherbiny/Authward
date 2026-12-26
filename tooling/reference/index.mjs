import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { peerPackages } from '../ci/peers.mjs'
import { publicApi } from './api.mjs'
import { renderCompatibility } from './compatibility.mjs'
import { extract } from './extract.mjs'
import { optionTypes } from './options.mjs'
import { createProgram, entryPoints, packageExports } from './program.mjs'
import {
  renderApi,
  renderEndpoints,
  renderErrorIndex,
  renderEvents,
  renderOptions,
} from './render.mjs'
import { packageSources } from './source.mjs'

export { endpointDoc } from './extract.mjs'
export { clientMethod } from './render.mjs'

/** Reads the whole reference from the source under `root`. */
export function collect(root) {
  const entries = entryPoints(root)
  const program = createProgram(root, entries)
  const found = extract(packageSources(root))
  const descriptions = JSON.parse(readFileSync(join(root, 'tooling/reference/events.json'), 'utf8'))
  return {
    ...found,
    events: found.events.map((e) => ({ ...e, description: descriptions[e.type] })),
    descriptions,
    api: publicApi(root, program, entries),
    options: optionTypes(program, entries),
    peers: peerPackages(root),
    packageExports: packageExports(root),
  }
}

function headings(markdown) {
  return new Set([...markdown.matchAll(/^## ([A-Z][A-Z0-9_]+)\b/gm)].map((m) => m[1]))
}

function undocumentedCode(reference) {
  const exports = reference.api.flatMap((mod) =>
    mod.exports
      .filter((e) => !(e.from || e.doc))
      .map((e) => `export ${mod.importPath} ${e.name}: add JSDoc`),
  )
  const options = reference.options.flatMap((type) =>
    type.properties.filter((p) => !p.doc).map((p) => `option ${type.name}.${p.name}: add JSDoc`),
  )
  const endpoints = reference.endpoints
    .filter((e) => !e.doc)
    .map((e) => `endpoint ${e.method} ${e.path} (${e.file}): add JSDoc`)
  return [...exports, ...options, ...endpoints]
}

function undocumentedEvents(reference) {
  const emitted = new Set(reference.events.map((e) => e.type))
  const missing = reference.events
    .filter((e) => !e.description)
    .map((e) => `event ${e.type}: describe it in tooling/reference/events.json`)
  const stale = Object.keys(reference.descriptions)
    .filter((type) => !emitted.has(type))
    .map((type) => `event ${type}: nothing emits it; remove it from tooling/reference/events.json`)
  return [...missing, ...stale]
}

/** Everything public that has no description. Each line names what to fix. */
export function gaps(reference, errorsMarkdown) {
  const documented = headings(errorsMarkdown)
  const codes = reference.codes
    .filter((c) => !documented.has(c.code))
    .map((c) => `error ${c.code}: add a section to docs/reference/errors.md`)
  return [...undocumentedCode(reference), ...undocumentedEvents(reference), ...codes]
}

/** The generated files, by path from the repo root. */
export function render(reference) {
  const data = {
    endpoints: reference.endpoints.map(({ file: _file, ...rest }) => rest),
    events: reference.events,
    codes: reference.codes,
    options: reference.options,
    api: reference.api,
  }
  return {
    'docs/reference/api.md': renderApi(reference.api),
    'docs/reference/options.md': renderOptions(reference.options),
    'docs/reference/endpoints.md': renderEndpoints(reference.endpoints),
    'docs/reference/events.md': renderEvents(reference.events, reference.descriptions),
    'docs/reference/error-index.md': renderErrorIndex(reference.codes),
    'docs/reference/compatibility.md': renderCompatibility(reference.peers),
    'docs/reference/reference.json': `${JSON.stringify(data, null, 2)}\n`,
  }
}
