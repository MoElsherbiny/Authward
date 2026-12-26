import { code, HEADER, table } from './render.mjs'

const INTRO = `The versions of other packages that each Authward package works with, from the peer ranges in
its \`package.json\`. A package not listed here needs only other Authward packages.

- **Lowest tested** is the first version of the range. [Peer
  floors](../../.github/workflows/peer-floors.yml) runs the package's tests with exactly that
  version each night.
- **Newest tested** is the release line every pull request is tested with. The exact version is
  in \`pnpm-lock.yaml\`.

Versions in between are expected to work, but aren't all tested. A new major version is left out
until the tests pass with it. An optional package is needed only for the part that uses it.

At the lowest version, \`@authward/prisma\` is tested on SQLite only: the driver that its
PostgreSQL tests use needs Prisma 7.`

/** The compatibility table, one row per third-party peer. */
export function renderCompatibility(packages) {
  const rows = packages.flatMap(({ name, peers }) =>
    peers.map((peer) => [
      code(name),
      peer.optional ? `${code(peer.name)} (optional)` : code(peer.name),
      code(peer.range),
      peer.floor,
      peer.tested,
    ]),
  )
  const head = ['Package', 'Works with', 'Allowed', 'Lowest tested', 'Newest tested']
  return `${[HEADER, '', '# Compatibility', '', INTRO, '', table(head, rows)].join('\n')}\n`
}
