# Security Incident Runbooks

Steps to follow when something goes wrong in an app that uses Authward, or before a planned secret
rotation. Try them on test accounts before you need them.

| What happened                              | Go to                                                                                |
| ------------------------------------------ | ------------------------------------------------------------------------------------ |
| You want to rotate `AUTH_SECRET`           | [Planned rotation](#planned-rotation-zero-downtime)                                  |
| `AUTH_SECRET` leaked                       | [Emergency rotation](#emergency-rotation-confirmed-auth_secret-leak)                 |
| A JWT signing key leaked                   | [JWKS key compromise](#emergency-jwks-key-compromise)                                |
| An API key, client secret or token leaked  | [Compromise containment](#3-oauth-saml-scim-webhook--api-key-compromise-containment) |
| Someone took over an account               | [Account takeover](#4-account-takeover--mass-session-revocation)                     |
| You must sign everyone out                 | [Mass revocation](#mass-session-revocation-organization-or-global-incident)          |
| You suspect that the audit log was changed | [Tamper check](#5-audit-log-tamper-chain-verification)                               |

The `auth.api` calls below run in your server code or a one-off script that imports your `auth`
instance. Most of them have no HTTP route.

Found a vulnerability in Authward itself? Report it privately, as [SECURITY.md](../../SECURITY.md)
explains.

---

## 1. Master secret rotation (`AUTH_SECRET` & `previousSecrets`)

### Planned rotation (zero downtime)

1. Generate a fresh 32+ character high-entropy secret:

   ```bash
   npx @authward/cli secret
   ```

2. Update your secret manager / deployment environment:
   - Set `AUTH_SECRET` to the **new** secret.
   - Set `AUTH_PREVIOUS_SECRETS` (or `previousSecrets: [oldSecret]`) to the **previous** secret.
3. Deploy across all application instances.
   - New cookies, cookie caches, sealed OAuth/TOTP/JWKS secrets, and audit signatures are minted
     with the new secret.
   - Existing sessions, sealed rows, backup codes, and audit rows signed with the old secret
     continue to verify seamlessly.
4. Move the stored values to the new secret. Nothing does this by itself for users who don't sign
   in, so **waiting is not enough**:

   ```bash
   npx @authward/cli reseal --preview   # what still depends on an old secret
   npx @authward/cli reseal             # move it
   ```

   Run it with the same `AUTH_SECRET` and `AUTH_PREVIOUS_SECRETS` as the app. It covers two-factor
   secrets, provider tokens, SSO client secrets, webhook secrets and JWT signing keys, and any
   column a plugin of yours declares. On Workers, call `auth.api.resealSecrets({ body: {} })` from a
   one-off job inside the app instead.

5. Read the notes the command prints about **hashes, which can't be moved**:
   - Backup codes made before the rotation stop working when the old secret goes. Ask those users
     to make new ones first.
   - Audit rows signed before the rotation fail `verifyAuditLog` afterwards. Keep the old secret
     until those rows pass their retention, or verify and archive them first.
6. Once `session.maxLifetime` (30 days by default) has passed and the command reports nothing left,
   remove the retired secret and redeploy. Removing it earlier only signs out sessions whose cookie
   was made with it.

### Emergency rotation (confirmed `AUTH_SECRET` leak)

A secret in `previousSecrets` is still trusted to sign cookies. **A leaked secret never goes there.**

1. Deploy a fresh `AUTH_SECRET` on its own, without `AUTH_PREVIOUS_SECRETS`. Every session cookie
   and cookie cache made with the leaked secret stops working at once. Until step 2 is done,
   authenticator apps, SSO with a client secret and webhooks fail, because their stored secrets
   can't be opened.
2. Straight away, move the stored values from your own machine or a one-off job that serves no
   requests. Only this process is given the leaked secret:

   ```bash
   AUTH_SECRET="$NEW_SECRET" AUTH_PREVIOUS_SECRETS="$LEAKED_SECRET" npx @authward/cli reseal --yes
   ```

3. Backup codes can't be moved. Tell users with two-factor to make new ones.
4. If a copy of the database may have leaked too, treat everything sealed in it as known to the
   attacker: have users set up their authenticator app again, rotate SSO client secrets, webhook
   secrets and provider client secrets. With `@authward/jwt`, call
   `auth.api.rotateSigningKeys({ body: { revoke: true } })` right after the deploy: old signing keys
   stay trusted in `GET /jwks` for up to `rotateEvery` plus `gracePeriod` until this deletes them.
   Then flush the JWKS caches of your other services (Runbook 2).
5. Audit rows from before the leak can no longer prove who wrote them. Export them, record a new
   checkpoint (Runbook 5) and review recent `admin.*`, `api-key.*` and `sign-in.*` events.

---

## 2. JWKS signing key rotation (`@authward/jwt`)

`@authward/jwt` automatically rotates keys every `rotateEvery` (default 30 days) and keeps
retired public keys in `GET /jwks` for `gracePeriod` (default 1 day). A new key is published for
an hour before it signs. To start a rotation yourself, call
`auth.api.rotateSigningKeys({ body: {} })`.

### Emergency JWKS key compromise

1. Keep a copy of the `jwks` table offline if you need it as evidence.
2. Call `auth.api.rotateSigningKeys({ body: { revoke: true } })`. It deletes every signing key and
   makes a new one. Other servers of your app drop the old key from memory within a minute.
3. **Flush JWKS caches** on downstream resource servers / API gateways (default `GET /jwks`
   `Cache-Control` is 5 minutes; `createJwtVerifier` refetches when an unknown `kid` arrives, but
   restarting or clearing caches immediately drops the compromised `kid`).
4. Note that already-issued JWTs remain valid on downstream services until their `exp` (default
   15 minutes) or until the compromised `kid` leaves downstream JWKS caches. Keep `expiresIn`
   short for high-privilege APIs.

---

## 3. OAuth, SAML, SCIM, webhook & API-key compromise containment

| Compromised credential                  | Immediate containment                                                                                                                                                                                       | Follow-up                                                                                                        |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| **User API key**                        | As an admin, turn it off for good with `POST /admin/revoke-api-key`. As its owner, delete or rotate it (`POST /api-key/delete` or `/api-key/rotate`). The next `auth.api.verifyApiKey` refuses the old key. | Audit `api-key.*` events and downstream API access logs.                                                         |
| **M2M OAuth client secret**             | Call `auth.api.rotateOAuthClientSecret({ body: { clientId } })` or `auth.api.deleteOAuthClient({ body: { clientId } })`. The old secret stops authenticating immediately unless you pass `overlap`.         | Short-lived M2M JWTs (`client+jwt`, default 5 min) expire automatically.                                         |
| **OpenID Connect client secret**        | Call `auth.api.rotateOidcClientSecret({ body: { clientId } })`. The old secret stops at once. For a planned change, `overlap: 86400` keeps it for a day.                                                    | Review `oidc.token-issued` events of that client; `auth.api.updateOidcClient` with `disabled: true` cuts it off. |
| **SCIM directory token**                | Call `auth.api.deleteScimToken({ body: { organizationId, tokenId } })` and issue a replacement via `auth.api.createScimToken`.                                                                              | Review `scim.*` audit events for unauthorized user/group modifications.                                          |
| **Enterprise SSO / SAML connection**    | Disable or update the connection immediately (`auth.api.updateSsoConnection` with `enabled: false`, or `auth.api.deleteSsoConnection`; rotate IdP signing cert / client secret in the IdP first).           | Verify verified domains (`auth.api.listSsoDomains`) and recent `sso.*` / `saml.*` sign-ins.                      |
| **Social OAuth provider client secret** | Rotate the secret in the provider console (Google, GitHub, Microsoft, etc.), update your app's environment variable, and redeploy.                                                                          | Review linked accounts created during the exposure window.                                                       |
| **Webhook signing secret**              | Call `auth.api.rotateWebhookSecret({ body: { endpointId } })` and update the receiver's verification secret.                                                                                                | Inspect `auth.api.listWebhookDeliveries` for replay or unexpected delivery attempts.                             |

---

## 4. Account takeover & mass session revocation

### Single user compromise

1. **Ban the user immediately** via the Admin Dashboard or `auth.api.banUser`:
   - Revokes all active sessions for that user and deletes any pending `sign-in-challenge:*` rows
     so in-flight MFA challenges cannot complete.
   - Disables the user's API keys from verifying (`ownerAllowed` rejects banned users).
2. Inspect the user's activity with `auth.api.queryAuditEvents({ query: { userId } })` to identify
   attacker IPs, newly added passkeys/2FA devices, linked OAuth accounts, or minted API keys.
3. Reset the user's password, remove unauthorized passkeys/API keys/trusted devices, then unban
   once the account owner has regained control.

### Compromised admin account

1. From another **owner** account (listed in `adminUserIds`), ban the compromised admin or
   downgrade their role to `user` via `auth.api.setRole`.
2. Query every action taken by that admin using
   `auth.api.queryAuditEvents({ query: { actorId: compromisedAdminId } })`.
3. Reverse unauthorized role changes, unbans, impersonations, or user edits.

### Mass session revocation (organization or global incident)

1. **If `session.cookieCache` is on:** turn it off and deploy. A cached session otherwise keeps working
   for up to its `maxAge` (5 minutes by default).
2. **Revoke stored sessions:**
   - For specific users: call `auth.api.revokeUserSessions` per affected user (also revoking any
     entries in `secondaryStorage` when configured).
   - To sign everyone out: empty the `session` table and delete the `authward:session*` keys in
     `secondaryStorage`. Don't change `AUTH_SECRET` for this: it would also break authenticator
     apps, backup codes, SSO and webhooks. If the secret itself leaked, follow Runbook 1.

---

## 5. Audit-log tamper-chain verification

When `auditLog()` is enabled, every `auditEvent` row is HMAC-signed using a key derived from
`AUTH_SECRET` and chained to the hash of the preceding row.

### Routine & incident verification

```ts
const report = await auth.api.verifyAuditLog({
  query: { checkpoint: lastCheckpoint },
})
// { valid: true, checked: 1840, erased: 3, problems: [], checkpoint: '...' }
```

1. **Schedule daily verification** and store `report.checkpoint` in immutable external storage (e.g.,
   write-once object storage / WORM bucket or SIEM). Passing it to the next check catches tail
   truncation even when someone also deletes or restores the stored chain ends.
2. **Investigating `report.valid === false`:**
   - `edited` — a row's event type, detail, timestamp, user, IP, or expiry was modified directly
     in the database.
   - `missing-previous` — a non-expired row was deleted from the middle of the chain.
   - `unsigned` — a row was inserted directly into the table, or its signature was removed.
   - `duplicate` — a signed row was duplicated inside the table.
   - `missing-newest` or `heads-missing` — the newest rows, or the ends of the chains, were deleted.
   - `missing-checkpoint` — a row from your stored checkpoint is gone: the log was emptied or
     replaced by an older copy.
3. **Export forensic evidence** before modifying anything:

   ```ts
   // Repeat with `cursor: part.nextCursor` until it is null, to get every event.
   const part = await auth.api.exportAuditEvents({
     query: { format: 'ndjson' },
   })
   ```

   (`csv` exports automatically guard against spreadsheet formula injection.)

4. **GDPR erasure compatibility:** Rows anonymized via `eraseAuditUser(context, userId)` retain
   their chain validity and appear in `report.erased` without triggering tampering errors.
