# Authward documentation

New here? Start with [Getting started](getting-started.md): 10 minutes to an app with sign-up and
sign-in. The same docs, with search, are at
[authward.buildwithsherbo.com/docs](https://authward.buildwithsherbo.com/docs).

| I want to                         | Go to                                 |
| --------------------------------- | ------------------------------------- |
| Build my first app                | [Getting started](getting-started.md) |
| Add one feature                   | [Features](#features)                 |
| Reach a goal, step by step        | [Guides](#guides)                     |
| Look up an option, route or error | [Reference](#reference)               |
| Fix an error                      | [Troubleshooting](TROUBLESHOOTING.md) |
| Check the security                | [Security](#security)                 |
| Change Authward itself            | [Contribute](#contribute)             |

## Features

### Set up

- [Core: `createAuth`, hooks and server calls](api/core.md)
- [Database adapters](api/adapters.md)
- [Command line: init, generate, migrate, doctor](api/cli.md)
- [Typed client](api/client.md)
- [Server frameworks](api/integrations.md): Next.js, Express, Fastify, NestJS, Hono, Koa, Elysia, AdonisJS
- [Full-stack frameworks](api/fullstack.md): SvelteKit, Astro, Nuxt, React Router, TanStack Start,
  SolidStart, Qwik
- [Angular](api/angular.md), [React Native and Expo](api/expo.md),
  [desktop apps](api/desktop.md)
- [Runtimes: Node.js, Bun, Deno and edge](api/runtimes.md), [Cloudflare Workers](api/workers.md)

### Sign people in

- [Email and password](api/email-password.md)
- [Social sign-in](api/social.md)
- [Magic links, emailed and texted codes, guests](api/passwordless.md)
- [Passkeys](api/passkey.md)
- [Sessions, cookies and CSRF](api/sessions.md)
- [Several accounts in one browser](api/multi-session.md)
- [One-time tokens](api/one-time-token.md)
- [CLI and TV sign-in](api/device-authorization.md)

### Protect accounts

- [Two-factor, trusted devices, risk checks and rate limits](api/plugins.md)
- [Audit log](api/audit-log.md)
- [Privacy: consent, export and erasure](api/privacy.md)

### Serve teams and companies

- [Organizations, teams and permissions](api/organization.md)
- [Admin and user management](api/admin.md), [admin dashboard](api/dashboard.md)
- [Single sign-on with OpenID Connect](api/sso.md), [with SAML](api/saml.md)
- [User provisioning with SCIM](api/scim.md)
- [Self-service SSO setup](api/sso-setup.md)
- [Billing with Stripe](api/stripe.md)

### Connect apps and services

- [API keys](api/api-key.md)
- [JWTs](api/jwt.md), [machine-to-machine access](api/client-credentials.md)
- [Be an OpenID Connect provider](api/oidc-provider.md), [MCP servers](api/mcp.md)
- [Webhooks](api/webhooks.md)

### Screens and email

- [Prebuilt screens](api/ui.md) for React, Vue, Solid, Svelte, Angular and React Native
- [Email templates and senders](api/email-templates.md)

### Run it

- [Logs, traces, metrics and health checks](api/observability.md)
- [Devtools panel](api/devtools.md)
- [Import users: the `migrate` package](api/migrate.md)

## Guides

- [Deployment and reverse proxies](guides/deployment-and-proxies.md)
- [Email verification, password reset and confirmation flows](guides/email-flows.md)
- [Error handling](guides/error-handling.md)
- [Upgrading Authward](guides/upgrading.md)
- [Go live and operate Authward](guides/operating-authward.md)
- [Test your app](guides/testing-your-app.md)
- [Move your users to Authward](guides/migrating.md)
- [Build a multi-tenant SaaS](guides/multi-tenant-saas.md)
- [Roles and permissions](guides/roles-and-permissions.md)
- [Set up SSO and SCIM for each identity provider](guides/identity-providers/README.md)
- [Enterprise readiness checklist](guides/enterprise-readiness.md)
- [Compliance: GDPR, SOC 2 and HIPAA](guides/compliance.md)
- [Share sessions and limits between servers](guides/shared-storage.md)
- [Use Supabase as the database](guides/supabase.md)
- [Use a framework we don't list](guides/other-frameworks.md)
- [Build a plugin](guides/build-a-plugin.md), [build an adapter](guides/community-adapter.md)

## Reference

- [Options](reference/options.md)
- [Endpoints](reference/endpoints.md)
- [Error codes](reference/errors.md), and a [short index of them](reference/error-index.md)
- [Events](reference/events.md)
- [Exports of every package](reference/api.md)
- [Compatibility](reference/compatibility.md): the framework and database versions that work

These are generated from the source, except the error descriptions.

## Security

- [Report a vulnerability](../SECURITY.md)
- [Threat model](security/threat-model.md)
- [OWASP ASVS 5.0 checklist](security/asvs.md)
- [Incident runbooks](security/runbooks.md)
- [Supply chain](security/supply-chain.md)

## Contribute

- [How to contribute](../CONTRIBUTING.md), [writing documentation](community/writing-docs.md)
- [Architecture](ARCHITECTURE.md), [decision records](adr/README.md)
- [Developer guide](DEVELOPER_GUIDE.md), [testing](TESTING.md)
- [Plugins we'd like to see](community/plugin-ideas.md)
- For maintainers: [releasing](../RELEASING.md)
