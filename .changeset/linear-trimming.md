---
"@authward/core": patch
"@authward/node": patch
"@authward/jwt": patch
"@authward/expo": patch
"@authward/devtools": patch
"@authward/migrate": patch
"@authward/cli": patch
"@authward/astro": patch
"@authward/nuxt": patch
"@authward/qwik": patch
"@authward/react-router": patch
"@authward/solid-start": patch
"@authward/sveltekit": patch
"@authward/tanstack-start": patch
---

Trimming slashes, dashes and symbols from paths, slugs and passwords no longer slows down on very long values, and `generate --diff` never overwrites a migration file that appears while it runs.
