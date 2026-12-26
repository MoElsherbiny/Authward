# Upgrading Authward

All 44 `@authward/*` packages share one lockstep version. Mixing versions across packages (such as
`@authward/core` `1.2.0` with `@authward/plugins` `1.1.0`) is not supported and can cause type or
runtime mismatches.

## 1. Check the release notes

Before upgrading, review the [changelog](../../CHANGELOG.md) and the
[GitHub releases page](https://github.com/MoElsherbiny/Authward/releases) for:

- New tables or columns added by core or plugins you enable.
- Deprecated options or breaking changes in major versions.
- Security fixes that change defaults.

## 2. Upgrade every `@authward/*` package together

Run the CLI upgrade command from your project directory:

```bash
npx @authward/cli@latest upgrade --preview   # inspect the package manager command first
npx @authward/cli@latest upgrade             # update all @authward/* packages in lockstep
```

The command detects your package manager (`pnpm`, `npm`, `yarn`, or `bun`), moves every installed
`@authward/*` dependency and devDependency to the CLI's version in one step, never downgrades, and
leaves workspace or file links untouched.

## 3. Update your database schema

Whenever a release adds tables, columns or indexes for core or a plugin you use, update your schema
before deploying.

### Drizzle

```bash
npx @authward/cli generate
npx drizzle-kit generate
npx drizzle-kit migrate
```

### Prisma

```bash
npx @authward/cli generate --output prisma/auth.prisma
npx prisma migrate dev
npx prisma generate
```

### Kysely

```bash
npx @authward/cli migrate
```

`migrate` prints the SQL diff and asks before applying. In CI or deployment pipelines, pass `--yes`.

### Plain SQL / Cloudflare D1

```bash
npx @authward/cli generate --adapter sql --provider sqlite --diff --output migrations/0002_auth.sql
npx wrangler d1 migrations apply auth --remote
```

### MongoDB

`@authward/mongodb` creates required indexes automatically on startup unless you set
`createIndexes: false`.

### Guard schema drift in CI

Add a schema check to your CI workflow so an upgrade or new plugin never ships without a matching
migration:

```bash
npx @authward/cli generate --check
```

`--check` writes nothing and exits with `1` if the schema file is out of date. For Drizzle and
Prisma, formatting differences and your own tables or relations are ignored.

## 4. Refresh AI agent skills (if installed)

If you use coding agents with Authward's bundled skills, refresh them so your assistant sees the
updated APIs and options:

```bash
npx @authward/cli skills add --overwrite
```

## 5. Run production checks

Verify configuration, schema alignment, version lockstep, and security posture before deploying:

```bash
npx @authward/cli doctor --production
```

`doctor` exits with `1` on problems (and on warnings with `--production`), including mismatched
`@authward/*` package versions or missing columns.

## 6. Rotating `AUTH_SECRET` without downtime

If your upgrade includes a planned secret rotation, move stored encrypted values before retiring
the old secret:

1. Generate a new secret with `npx @authward/cli secret`.
2. Deploy with `AUTH_SECRET` set to the new secret and `AUTH_PREVIOUS_SECRETS` set to the previous
   secret.
3. Preview and re-encrypt stored secrets (TOTP secrets, OAuth tokens, SSO/webhook secrets, JWKS
   signing keys):

   ```bash
   npx @authward/cli reseal --preview
   npx @authward/cli reseal
   ```

   On Cloudflare Workers (where the CLI cannot open D1 bindings directly), run
   `auth.api.resealSecrets({ body: {} })` from a protected server job instead.
4. Once `npx @authward/cli reseal --preview` exits with `0` and `session.maxLifetime` (30 days by
   default) has elapsed, remove the old secret from `AUTH_PREVIOUS_SECRETS` and redeploy.

Never place a leaked secret in `AUTH_PREVIOUS_SECRETS`. Follow the
[emergency rotation runbook](../security/runbooks.md#emergency-rotation-confirmed-auth_secret-leak)
instead.

## Versioning and deprecation policy

Authward follows [semantic versioning](https://semver.org):

- **Patch releases (`1.0.x`):** bug fixes and security patches.
- **Minor releases (`1.x.0`):** backward-compatible features and new optional plugin capabilities.
  Any API scheduled for removal is marked `@deprecated` in JSDoc and noted in the changelog for at
  least one minor release before removal.
- **Major releases (`x.0.0`):** breaking changes, paired with upgrade notes in the changelog.
- **Security fixes** may tighten unsafe behavior in a minor or patch release; check the release
  notes when upgrading.

See [SUPPORT.md](../../SUPPORT.md) for active and maintenance release windows and supported runtime
versions.

## Related pages

- [CLI reference](../api/cli.md): `upgrade`, `generate`, `migrate`, `doctor`, `reseal` and `skills`
- [Operating Authward](operating-authward.md): launch checklist and recurring maintenance jobs
- [Security incident runbooks](../security/runbooks.md): planned and emergency key rotation
- [Compatibility](../reference/compatibility.md): supported framework, ORM and runtime versions
