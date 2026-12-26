import type { Framework } from './options'

/** How a generated server file reads its settings. */
export interface EnvCode {
  readonly imports: readonly string[]
  /** Statements that must run before the first read. */
  readonly setup: readonly string[]
  /** The expression that reads one variable, a string or undefined. */
  readonly read: (name: string) => string
  /** False when AUTH_SECRET and AUTH_URL never reach `process.env`, where core looks. */
  readonly inProcess: boolean
  /** The expression that is true only on a live server. */
  readonly live: string
}

const LIVE = "process.env.NODE_ENV === 'production'"
const NOT_BUILDING = "process.env.NEXT_PHASE !== 'phase-production-build'"

/**
 * Each framework's own way to read the environment. SvelteKit and Astro keep `.env` out of
 * `process.env`, so a file that reads `process.env` there never sees AUTH_SECRET.
 */
export function envCode(framework: Framework): EnvCode {
  if (framework === 'sveltekit')
    return {
      imports: ["import { env } from '$env/dynamic/private'"],
      setup: [],
      read: (name) => `env.${name}`,
      inProcess: false,
      live: '!dev && !building',
    }
  if (framework === 'astro')
    return {
      imports: ["import { getSecret } from 'astro:env/server'"],
      setup: [],
      read: (name) => `getSecret('${name}')`,
      inProcess: false,
      // The CLI loads this file outside Vite, where `import.meta.env` doesn't exist.
      live: 'import.meta.env?.PROD === true',
    }
  const read = (name: string): string => `process.env.${name}`
  if (framework === 'solid-start')
    return {
      imports: ["import { existsSync } from 'node:fs'"],
      setup: [
        '// Not every SolidStart version loads .env itself. A variable already set always wins.',
        "if (process.env.NODE_ENV !== 'production' && existsSync('.env')) process.loadEnvFile('.env')",
      ],
      read,
      inProcess: true,
      live: LIVE,
    }
  // `next build` loads the file with NODE_ENV set to production, before any setting exists.
  const live = framework === 'next' ? `${LIVE} && ${NOT_BUILDING}` : LIVE
  return { imports: [], setup: [], read, inProcess: true, live }
}

/** Frameworks whose dev server loads the auth file again after an edit, or more than once. */
const RELOADING: readonly Framework[] = [
  'next',
  'sveltekit',
  'astro',
  'nuxt',
  'qwik',
  'solid-start',
  'tanstack-start',
  'react-router',
]

/** True when the auth file may be evaluated several times in one process. */
export function reloads(framework: Framework): boolean {
  return RELOADING.includes(framework)
}
