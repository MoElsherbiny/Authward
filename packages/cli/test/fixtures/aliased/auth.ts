// Only a framework's bundler knows most of these imports, so the CLI has to stand in for it.

// @ts-expect-error: an Astro module
import { getSecret } from 'astro:env/server'
// @ts-expect-error: a Workers module
import { waitUntil } from 'cloudflare:workers'
import { createAuth } from '@authward/core'
// @ts-expect-error: resolved through the paths of the tsconfig next to this file
import { store } from '@/db/store'
// @ts-expect-error: a SvelteKit module
import { env } from '$env/dynamic/private'
// @ts-expect-error: SvelteKit's own alias
import { appName } from '$lib/name'

export const auth = createAuth({
  appName,
  secret: env.ALIASED_SECRET ?? getSecret('ALIASED_SECRET'),
  database: store,
  advanced: { waitUntil },
})
