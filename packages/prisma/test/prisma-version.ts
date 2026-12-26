import { createRequire } from 'node:module'

const { version } = createRequire(import.meta.url)('prisma/package.json') as { version: string }

/**
 * Prisma 6 has its own database engine, writes a CommonJS client and reads the URL from the
 * schema. The peer range allows it, so tooling/ci/peer-floors.mjs runs these tests with it.
 */
export const PRISMA_6: boolean = version.startsWith('6.')
