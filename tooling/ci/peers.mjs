// The third-party packages Authward's packages take as peers, and the lowest version each
// range allows. `peer-floors.mjs` tests those versions, and the reference tool lists them in
// docs/reference/compatibility.md, so the page and the tests always agree.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** `>=5 <6` starts at 5.0.0, and `^7.1` at 7.1.0. */
export function floorOf(range) {
  const start = /^(?:>=|\^|~)?\s*(\d+(?:\.\d+){0,2})(?=\s|$)/.exec(range)?.[1]
  if (!start) throw new Error(`Can't tell where the range "${range}" starts.`)
  return [...start.split('.'), '0', '0'].slice(0, 3).join('.')
}

/** The release line of a version: `5.x`, or `0.45.x` where each minor may break. */
export function releaseLine(spec) {
  const [major, minor] = spec
    .replace(/^npm:.*@/, '')
    .replace(/^\D*/, '')
    .split('.')
  return major === '0' ? `0.${minor}.x` : `${major}.x`
}

/** Every package with third-party peers: its folder, and each peer's name, range and floor. */
export function peerPackages(root) {
  const dir = join(root, 'packages')
  return readdirSync(dir)
    .map((folder) => {
      const manifest = JSON.parse(readFileSync(join(dir, folder, 'package.json'), 'utf8'))
      const peers = Object.entries(manifest.peerDependencies ?? {})
        .filter(([name]) => !name.startsWith('@authward/'))
        .map(([name, range]) => ({
          name,
          range,
          floor: floorOf(range),
          tested: releaseLine(manifest.devDependencies[name]),
          optional: manifest.peerDependenciesMeta?.[name]?.optional === true,
        }))
      return { folder, name: manifest.name, peers }
    })
    .filter(({ peers }) => peers.length > 0)
}
