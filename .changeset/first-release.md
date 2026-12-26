---
'@authward/adonisjs': major
'@authward/angular': major
'@authward/angular-ui': major
'@authward/astro': major
'@authward/cli': major
'@authward/client': major
'@authward/core': major
'@authward/dashboard': major
'@authward/desktop': major
'@authward/devtools': major
'@authward/drizzle': major
'@authward/elysia': major
'@authward/email-templates': major
'@authward/expo': major
'@authward/fastify': major
'@authward/hono': major
'@authward/jwt': major
'@authward/koa': major
'@authward/kysely': major
'@authward/memory': major
'@authward/migrate': major
'@authward/mongodb': major
'@authward/native-ui': major
'@authward/nestjs': major
'@authward/next': major
'@authward/node': major
'@authward/nuxt': major
'@authward/passkey': major
'@authward/plugins': major
'@authward/prisma': major
'@authward/qwik': major
'@authward/react-router': major
'@authward/react-ui': major
'@authward/saml': major
'@authward/solid-start': major
'@authward/solid-ui': major
'@authward/stripe': major
'@authward/svelte-ui': major
'@authward/sveltekit': major
'@authward/tanstack-start': major
'@authward/test-utils': major
'@authward/ui-core': major
'@authward/vue-ui': major
'@authward/workers': major
---

The first release of Authward: authentication for TypeScript that runs on Node.js, Bun, Deno and Cloudflare Workers.

**Sign-in**

- Email and password with scrypt, breached and common password checks, lockout and emailed links that mail scanners can't trigger.
- 30 social providers, presets for Auth0, Okta, Keycloak, Entra ID, Cognito and more, Google One Tap, also in the prebuilt sign-in screens, and social sign-in on preview deployments.
- Passkeys, magic links, email and text codes, usernames, guests, and devices without a keyboard.
- Two-factor with an authenticator app, codes, passkeys and backup codes, step-up checks, trusted devices and risk checks.

**Teams and companies**

- Organizations with teams, roles and custom permissions, API keys for users and organizations, an admin API and dashboard with safe impersonation.
- Single sign-on with OpenID Connect and SAML, required SSO, single logout, SCIM directory sync, and setup links for a customer's IT team.
- An OpenID Connect provider with consent, logout, PAR, DPoP and sign-in for MCP clients.
- A tamper-evident audit log, signed webhooks, and privacy export, erasure and retention.
- Subscriptions with Stripe.

**For developers**

- Adapters for Drizzle, Kysely, Prisma, MongoDB and Cloudflare D1, KV and Durable Objects, and Redis storage.
- Integrations for 15 server frameworks, and typed clients for React, Vue, Svelte, Solid, Angular, Expo, Electron and Tauri.
- The same 30 accessible screens for React, Vue, Solid, Svelte, Angular and React Native, in six languages.
- `npx @authward/cli init` for a working setup, `doctor` to check it, `reseal` after a secret rotation, and importers from other auth systems.
- An OpenAPI document of your routes, and test helpers for your own app.
