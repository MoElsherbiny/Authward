/**
 * Which packages ship an AI agent skill, when an agent should use it, and which API docs
 * go in as references. The README of each package is the skill's body.
 * `test-utils` is intentionally omitted: it is a test-harness package without a `docs/api`
 * page or a `skill` folder in its `package.json#files`.
 */
export const SKILLS = {
  core: {
    when: 'Use when creating or configuring createAuth: sessions, email and password, social sign-in, passwordless, cookies, rate limits, hooks or errors.',
    refs: [
      'core',
      'sessions',
      'email-password',
      'social',
      'passwordless',
      'observability',
      'runtimes',
    ],
  },
  client: {
    when: 'Use when calling Authward from a browser or app: createAuthClient, useSession and the React, Vue, Solid or Svelte bindings.',
    refs: ['client'],
  },
  plugins: {
    when: 'Use when adding security or product plugins: two-factor, trusted devices, risk checks, audit log, privacy requests, organizations, admin, API keys, SSO, SCIM or webhooks.',
    refs: [
      'plugins',
      'audit-log',
      'privacy',
      'organization',
      'admin',
      'api-key',
      'multi-session',
      'one-time-token',
      'sso',
      'sso-setup',
      'scim',
      'webhooks',
      'oidc-provider',
      'device-authorization',
      'client-credentials',
      'mcp',
    ],
  },
  cli: {
    when: 'Use when running npx @authward/cli commands: init, generate, migrate, doctor, secret, reseal, upgrade, ui add, skills add or mcp.',
    refs: ['cli'],
  },
  next: {
    when: 'Use when serving Authward from Next.js App Router: route handlers, getSession in Server Components and cookies in Server Actions.',
    refs: ['integrations'],
  },
  node: {
    when: 'Use when serving Authward from node:http, Express or Connect with toNodeHandler.',
    refs: ['integrations'],
  },
  fastify: {
    when: 'Use when serving Authward from Fastify with the authwardFastify plugin.',
    refs: ['integrations'],
  },
  hono: {
    when: 'Use when serving Authward from Hono on Node.js, Bun, Deno or Cloudflare Workers, or guarding Hono routes.',
    refs: ['integrations'],
  },
  koa: {
    when: 'Use when serving Authward from Koa or guarding Koa routes.',
    refs: ['integrations'],
  },
  elysia: {
    when: 'Use when serving Authward from Elysia on Bun or Node.js, or guarding Elysia routes.',
    refs: ['integrations'],
  },
  adonisjs: {
    when: 'Use when serving Authward from AdonisJS or guarding Adonis routes.',
    refs: ['integrations'],
  },
  nestjs: {
    when: 'Use when serving Authward from NestJS or guarding controllers with AuthwardModule.',
    refs: ['integrations'],
  },
  drizzle: {
    when: 'Use when connecting Authward to a database through Drizzle ORM, including Cloudflare D1.',
    refs: ['adapters'],
  },
  prisma: {
    when: 'Use when connecting Authward to a database through Prisma.',
    refs: ['adapters'],
  },
  kysely: {
    when: 'Use when connecting Authward through Kysely or creating tables with npx @authward/cli migrate.',
    refs: ['adapters'],
  },
  mongodb: { when: 'Use when connecting Authward to MongoDB.', refs: ['adapters'] },
  memory: {
    when: 'Use when testing Authward or building a demo with the in-memory adapter.',
    refs: ['adapters'],
  },
  jwt: {
    when: 'Use when other services need to check who is signed in with short-lived JWTs and a JWKS endpoint.',
    refs: ['jwt'],
  },
  migrate: {
    when: 'Use when moving users to Authward from Better Auth, Auth.js, Clerk, Supabase, Firebase or Auth0 and keeping their passwords.',
    refs: ['migrate'],
  },
  devtools: {
    when: 'Use when debugging sign-in in development: the devtools() plugin and the browser panel showing the session, cookies, plugins and recent events.',
    refs: ['devtools'],
  },
  stripe: {
    when: 'Use when charging users or organizations with Stripe: plans, checkout, trials, seats, the billing portal and checks of what a plan includes.',
    refs: ['stripe'],
  },
  passkey: { when: 'Use when adding passkey (WebAuthn) sign-in.', refs: ['passkey'] },
  workers: {
    when: 'Use when running Authward on Cloudflare Workers with D1, KV or Durable Objects.',
    refs: ['workers', 'adapters'],
  },
  saml: {
    when: 'Use when a customer signs in through a SAML identity provider such as Okta, Entra ID or Google Workspace.',
    refs: ['saml'],
  },
  dashboard: {
    when: 'Use when mounting the admin dashboard for users, sessions, organizations, API keys and the audit log.',
    refs: ['dashboard'],
  },
  'email-templates': {
    when: 'Use when sending Authward emails: verification, password reset, magic links and codes, in English or Arabic.',
    refs: ['email-templates'],
  },
  'ui-core': {
    when: 'Use when building custom sign-in screens on the headless flow state machines, or theming the ready-made screens.',
    refs: ['ui'],
  },
  'react-ui': {
    when: 'Use when adding the ready-made React sign-in, account and organization screens, or copying them with npx @authward/cli ui add.',
    refs: ['ui'],
  },
  'vue-ui': {
    when: 'Use when adding the ready-made Vue sign-in, account and organization screens.',
    refs: ['ui'],
  },
  'solid-ui': {
    when: 'Use when adding the ready-made Solid sign-in, account and organization screens.',
    refs: ['ui'],
  },
  'svelte-ui': {
    when: 'Use when adding the ready-made Svelte 5 sign-in, account and organization screens.',
    refs: ['ui'],
  },
  angular: {
    when: 'Use when adding Authward to an Angular app: the provider, the session signal, route guards, the HTTP interceptor or server rendering.',
    refs: ['angular', 'client'],
  },
  'angular-ui': {
    when: 'Use when adding the ready-made Angular sign-in, account and organization screens.',
    refs: ['ui'],
  },
  expo: {
    when: 'Use when adding Authward to a React Native or Expo app: secure token storage, social sign-in in the system browser, passkeys, the biometric lock or foreground refresh.',
    refs: ['expo', 'client'],
  },
  desktop: {
    when: 'Use when adding Authward to an Electron or Tauri app: sign-in in the system browser with a loopback or deep link, and the session token in the OS keychain.',
    refs: ['desktop', 'expo', 'client'],
  },
  sveltekit: {
    when: 'Use when adding Authward to a SvelteKit app: the handle hook, the session in locals, or cookies in form actions.',
    refs: ['fullstack', 'client'],
  },
  astro: {
    when: 'Use when adding Authward to an Astro site: the auth API route, middleware, the session in locals, or cookies in actions.',
    refs: ['fullstack', 'client'],
  },
  nuxt: {
    when: 'Use when adding Authward to a Nuxt or Nitro app: the server route, server middleware, the session in server routes, or cookies.',
    refs: ['fullstack', 'client'],
  },
  'react-router': {
    when: 'Use when adding Authward to a React Router 7 or Remix app: the auth resource route, requireSession in loaders, or cookies in actions.',
    refs: ['fullstack', 'client'],
  },
  'tanstack-start': {
    when: 'Use when adding Authward to a TanStack Start app: the auth server route, the request middleware, or server functions.',
    refs: ['fullstack', 'client'],
  },
  'solid-start': {
    when: 'Use when adding Authward to a SolidStart app: the auth API route, middleware that fills event.locals, or server functions.',
    refs: ['fullstack', 'client'],
  },
  qwik: {
    when: 'Use when adding Authward to a Qwik City app: the auth endpoint, the plugin that shares the session, loaders or actions.',
    refs: ['fullstack', 'client'],
  },
  'native-ui': {
    when: 'Use when adding the ready-made React Native and Expo sign-in, account and organization screens.',
    refs: ['ui'],
  },
}
