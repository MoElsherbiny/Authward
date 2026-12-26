# Compliance: GDPR, SOC 2 and HIPAA

Authward gives you controls that these frameworks ask for. Compliance itself comes from
how you run your product: your policies, your contracts, your hosting and your people. This
guide maps each duty to the feature that helps with it. It is not legal advice.

## GDPR and UK GDPR

| Duty                                          | What to use                                                                                                                                 |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Lawful basis and consent (Art. 6, 7)          | `privacy({ consents })` stores each answer with its version, time, IP and user agent. Withdrawal is one call.                               |
| Right of access and portability (Art. 15, 20) | `GET /privacy/export` for the user, `auth.api.exportUserData` for requests by email. JSON, secrets left out.                                |
| Right to erasure (Art. 17)                    | `auth.api.eraseUser` with `delete` or `anonymize`. Audit events keep what happened without who.                                             |
| Storage limitation (Art. 5(1)(e))             | `auditLog({ retentionDays, retention })` and `runPrivacyRetention` with `inactiveUserDays`.                                                 |
| Security of processing (Art. 32)              | Password hashing, rate limits, two-factor, passkeys, risk checks and session controls. See the [threat model](../security/threat-model.md). |
| Breach detection and notice (Art. 33, 34)     | The [audit log](../api/audit-log.md) with `verifyAuditLog`, and [logs, traces and metrics](../api/observability.md) for alerts.             |
| Data minimisation (Art. 5(1)(c))              | Only email, name and an optional image are required. Add fields with `user.additionalFields` only when you need them.                       |

Write down where your database runs and who processes data for you, such as your email
provider. Those go in your privacy notice and your record of processing.

## SOC 2

| Criterion                                    | What to use                                                                                                                        |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| CC6.1 logical access                         | Sessions with expiry and refresh, role-based access with `admin` and `organization`, API keys with permissions.                    |
| CC6.2 and CC6.3 granting and removing access | `scim` for provisioning and deprovisioning from your identity provider, admin ban and session revoke.                              |
| CC6.6 strong authentication                  | `twoFactor`, `passkey`, `sso` with SAML or OIDC, and a policy to require them.                                                     |
| CC6.7 data in transit                        | Secure, HttpOnly, SameSite cookies, callback URLs limited to trusted origins, origin checks on every POST.                         |
| CC7.2 monitoring                             | The tamper-evident audit log forwarded to your SIEM, OpenTelemetry traces and metrics, health checks.                              |
| CC7.3 and CC7.4 incident response            | `auth.api.revokeUserSessions`, admin ban, key rotation with `previousSecrets`. See [Operating Authward](operating-authward.md).    |
| CC8.1 change management                      | Schema changes you review with `npx @authward/cli generate`. `npx @authward/cli doctor` in CI fails a deploy with an unsafe setup. |

An auditor will ask for evidence: export audit events on a schedule, reading on with `nextCursor`
until it is `null`, and keep them where the application can't change them.

## HIPAA

Authward doesn't store health data, but in a HIPAA app it controls who can reach it.

| Safeguard                                     | What to use                                                                          |
| --------------------------------------------- | ------------------------------------------------------------------------------------ |
| Unique user identification (164.312(a)(2)(i)) | One account per person; no shared logins. SSO for staff.                             |
| Automatic logoff (164.312(a)(2)(iii))         | Set `session.expiresIn` and `session.updateAge` short, as below.                     |
| Audit controls (164.312(b))                   | `auditLog` with `retentionDays: 2190`, six years, and export to storage you control. |
| Person or entity authentication (164.312(d))  | Two-factor or passkeys for everyone who can see health data.                         |
| Transmission security (164.312(e))            | Serve the app over HTTPS only. Cookies are marked Secure when the base URL is HTTPS. |

This signs people out after 15 idle minutes. Both values are in seconds:

```ts
createAuth({ session: { expiresIn: 15 * 60, updateAge: 60 } })
```

Sign a business associate agreement with your hosting and email providers. Authward runs in
your app, so there is no agreement to sign with Authward itself.

## Before an audit

- Run `auth.api.verifyAuditLog()` and keep the `checkpoint` it returns outside your database.
- Write down your retention periods and check that your options match them.
- Ask for an outside penetration test of your app, including its sign-in flows.

## Related pages

- [Privacy](../api/privacy.md) and [Audit log](../api/audit-log.md): how to set those plugins up
- [Enterprise readiness checklist](enterprise-readiness.md): what customers ask before they sign
