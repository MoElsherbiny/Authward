/** `./dist/a/index.js` → `./src/a/index.ts`, the source JSR publishes instead of the build. */
export function sourceOf(built) {
  return built.replace(/^\.\/dist\//, './src/').replace(/\.js$/, '.ts')
}

function resolveExportEntry(value, exists) {
  // JSR accepts only JS/TS/JSX/TSX/JSON modules; static CSS files ship on npm instead.
  if (typeof value === 'string' && value.endsWith('.css')) return { skip: true }
  const built = typeof value === 'string' ? value : (value.default ?? value.import)
  if (typeof built !== 'string' || !built.endsWith('.js')) return { skip: true }
  const source = sourceOf(built)
  return exists(source) ? { target: source } : { missing: true }
}

/**
 * Builds a package's jsr.json from its package.json. JSR publishes the TypeScript source, so
 * every export points at `src`, and tests stay out of the upload.
 * @param pkg the parsed package.json
 * @param exists tells whether a file exists, relative to the package
 * @returns the jsr.json object, or `null` when an export has no source file to point at
 */
export function jsrConfig(pkg, exists) {
  const exportsMap = {}
  for (const [key, value] of Object.entries(pkg.exports ?? {})) {
    if (key === './package.json') continue
    const entry = resolveExportEntry(value, exists)
    if (entry.missing) return null
    if (entry.skip) continue
    exportsMap[key] = entry.target
  }
  if (Object.keys(exportsMap).length === 0) return null
  return {
    name: pkg.name,
    version: pkg.version,
    license: pkg.license ?? 'MIT',
    exports: exportsMap,
    publish: {
      include: ['src/**', 'README.md', 'LICENSE'],
      exclude: [
        'src/**/*.test.ts',
        'src/**/*.test.tsx',
        'src/**/*.test-d.ts',
        'src/**/*.test-d.tsx',
        'test/**',
      ],
    },
  }
}

/** Deep equality for plain JSON values, so formatting never makes the check fail. */
export function sameJson(a, b) {
  return JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b))
}

function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys)
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, sortKeys(value[key])]),
  )
}
