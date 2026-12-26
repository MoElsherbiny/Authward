# Operating Authward

A guide for the people who run an app on Authward: what to set before launch, how to
handle users day to day, and what to do when something goes wrong.

## Before launch

- **Secret:** 32 or more random characters from `npx @authward/cli secret`, kept in a secret
  manager. Start-up fails on a weak or placeholder secret.
- **`baseURL` and HTTPS:** set `baseURL` to your public address and serve only over HTTPS.
  Email links and cookies are built from it.
- **Client IP:** name your host's real IP header in `advanced.ipAddressHeaders`, such as
  `cf-connecting-ip` on Cloudflare or `x-real-ip` behind nginx. Without it, everyone
  may share one looser limit on sign-in, and a warning is logged.
- **Final check:** run `npx @authward/cli doctor --production`. It exits with 1 when it finds a problem.
- **Emails after the response:** set `advanced.waitUntil`, so a slow mail service neither slows sign-up
  down nor shows by timing which addresses have an account.
- **Database:** on every release that adds a plugin, run `npx @authward/cli generate` and apply the
  result with your own migration tool. With the Kysely adapter, `npx @authward/cli migrate` does
  both. On serverless, keep rate limits and lockout in the database or in
  secondary storage, not in memory.
- **First admin:** put your own user id in `admin({ adminUserIds })`. Owners hold every
  permission, and only another owner can act on them. Give everyone else a role.
- **Two-factor for admins:** add `twoFactor()` and turn it on for every admin. The dashboard
  and risky admin routes ask for a recent second factor.
- **Audit log:** add `auditLog({ retentionDays })`. Pick a period that fits your legal
  needs; 90 days is the default. Run `auth.api.verifyAuditLog()` on a schedule and keep the
  `checkpoint` it returns outside the database. See [Audit log](../api/audit-log.md).

## The admin dashboard

Mount `@authward/dashboard` at a route such as `/auth-admin`, as
[the dashboard docs](../api/dashboard.md) explain. Admins sign in as usual, confirm their
second factor, and then see users, sessions, organizations, API keys and the audit log.

| Task                    | Where                                   | Audit event                                         |
| ----------------------- | --------------------------------------- | --------------------------------------------------- |
| Find a user             | Users, search by email                  | none                                                |
| Change a role           | User page, Access                       | `admin.role-changed`                                |
| Ban for a time, or lift | User page, Access                       | `admin.user-banned`, `admin.user-unbanned`          |
| Sign a user out         | User page, Sessions, End or End all     | `admin.session-revoked`, `admin.sessions-revoked`   |
| Delete a user           | User page, Delete user (type the email) | `admin.user-removal-requested`, then `user.deleted` |
| See who did what        | Audit log, filter by event or user id   | none                                                |

Each action goes through the admin plugin, so a support role sees only what its permissions
allow. Roles are set up as the [roles and permissions guide](roles-and-permissions.md) shows.

## Scheduled jobs

Run these from a cron job, such as a Cloudflare Cron Trigger. Once a day:

- `auth.api.purgeExpired()` deletes accounts whose deletion grace period has passed, old tokens,
  and expired rows of other tables: sessions, rate-limit counters, device codes, trusted devices,
  SSO setup links and OIDC refresh tokens. Schedule it even without the `privacy` plugin. Call it
  again while `more` is `true`.
- `auth.api.runPrivacyRetention({ body: {} })` with the `privacy` plugin does all of that too, and
  handles inactive accounts if you set `inactiveUserDays`. Run it instead of `purgeExpired()`.
- `auth.api.exportAuditEvents({ query: { format: 'csv', from, to, cursor } })` if you keep audit
  records longer than `retentionDays` somewhere else. Repeat with `nextCursor` until it is `null`:
  one answer holds up to 10,000 events. CSV cells are guarded against formula injection.
- `auth.api.verifyAuditLog({ query: { checkpoint } })` with the checkpoint of the last run, which
  you keep outside the database. Alert when `valid` is `false`.
- `auth.api.recheckSsoDomains({ body: {} })` with the `sso` plugin, and again while it answers `more`.
- `auth.api.syncStripe()` with the `stripe` plugin, to put right what a lost webhook left wrong.

Every minute:

- `auth.api.processWebhookDeliveries({ body: {} })` with the `webhooks` plugin, so retries don't wait
  for the next event. Call it again while it answers `more`.

## When something goes wrong

The [runbooks](../security/runbooks.md) have the full steps for each of these.

**A user's account is taken over.** Ban the user from the dashboard, which ends every
session at once. Ask them to reset their password, then lift the ban. Look at their audit
events for the IP address and the time it started.

**An admin's account is taken over.** Ban it from another owner account, or set its role to `user`.
If the admin's id is in `adminUserIds`, take it out and deploy. Check the audit log filtered by that
admin's user id for every action they took.

**The secret leaked.** Never put a leaked secret in `previousSecrets`: it would go on being trusted.
Follow the [emergency rotation
runbook](../security/runbooks.md#emergency-rotation-confirmed-auth_secret-leak), which replaces the
secret at once and moves the stored values in a separate step.

**You change the secret on schedule.** Put the new one in `secret` and the old one in
`previousSecrets`, then run `npx @authward/cli reseal`. Remove the old one only when the command
reports nothing left. The [rotation runbook](../security/runbooks.md#planned-rotation-zero-downtime)
has every step.

**An API key or client secret leaked.** Revoke or rotate the key. Rotating a machine
client's secret with `rotateOAuthClientSecret` stops the old one at once.

**A JWT signing key leaked.** Call `auth.api.rotateSigningKeys({ body: { revoke: true } })`. Services
that check JWTs pick up the new public key from the JWKS endpoint, but may trust the old one until
their cached copy expires. The [runbook](../security/runbooks.md#emergency-jwks-key-compromise) says
how to end that sooner.

## Watching it run

- Pass `onEvent` to `createAuth` to send security events to your logs or alerts. Watch for
  bursts of `sign-in.failed`, `admin.*` events at odd hours, and new admin roles.
- Logs never contain passwords, tokens, codes or hashes, and emails are masked, so they are
  safe to ship to a log service. Use `logger: { format: 'json' }` for log collectors.
- Pass an OpenTelemetry tracer and meter as `telemetry`, and point your load balancer at
  `GET /api/auth/ready`. [Logs, traces, metrics and health checks](../api/observability.md)
  lists every span and metric and three dashboard panels worth building.
- Report a security problem in Authward privately, as [SECURITY.md](../../SECURITY.md)
  explains.
