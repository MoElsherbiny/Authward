# Threat model

This page lists how each Authward flow can be attacked and what stops it, using STRIDE:
**S**poofing, **T**ampering, **R**epudiation, **I**nformation disclosure, **D**enial of
service and **E**levation of privilege. Use it to see what a flow defends against, and update it when
you change one.

Each control points to the tests that prove it. Paths that start with `test/` are under
`packages/core`, and other short paths under `packages/core/src`, unless a section says otherwise.

No system is unbreakable, so the goal is defense in depth: no single secret, row, header
or check should be enough to take over an account.

## What we protect and from whom

- **Assets:** user accounts, sessions, password hashes, OAuth tokens, 2FA secrets, backup
  codes, organization data and the app's secret.
- **Attackers:** anyone on the internet, a signed-in user trying to reach more than they
  should, a site that tries to ride a user's cookies, and someone who has stolen a copy of
  the database.
- **Trusted:** the app's own server code, its environment variables and the adapter it
  configures. Authward cannot protect an app whose server is already taken over.

## No single point of failure

| If an attacker gets…            | They still cannot…                                                                                                                                   |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| A copy of the database          | Sign in: session tokens and email links are stored as SHA-256 hashes, passwords as scrypt hashes, OAuth tokens and 2FA secrets are AES-GCM encrypted |
| One derived key                 | Use another purpose: keys for cookies, tokens and encryption are separate HKDF outputs                                                               |
| The old secret after a rotation | Use it once it is removed from `previousSecrets`                                                                                                     |
| A user's password               | Pass 2FA, a passkey challenge or a risk challenge when those are on                                                                                  |
| A forged `Host` header          | Put their site into an email link: links use `baseURL` or a trusted origin                                                                           |
| A guessed IP header             | Pick the IP Authward counts: only headers the app lists are read                                                                                     |

Defaults fail closed: an unknown origin, an unsigned cookie, an expired or reused token, a
missing permission or a bad option is refused, never let through.

## Sign-up and sign-in with a password

| STRIDE | Threat                                                      | Control                                                                                                                                                                                                                          | Tests                                                                                      |
| ------ | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| S      | Password guessing from many IPs                             | Lockout per account and network (10 in 15 minutes) and per account overall (50), per-IP rate limits, 3 per 10 s on sign-in                                                                                                       | `test/lockout.test.ts`, `test/rate-limit.test.ts`                                          |
| S      | Rotating IPv6 addresses to dodge limits                     | IPv6 counted per /64                                                                                                                                                                                                             | `rate-limit/ip-key.test.ts`                                                                |
| I      | Finding which emails have accounts                          | Same error, hashing work, lock and send time for unknown emails and wrong passwords; when `requireEmailVerification` is on, a correct password for an unverified account returns `EMAIL_NOT_VERIFIED` so the UI can offer resend | `test/attacks/requests.test.ts`, `test/email-timing.test.ts`, `test/email-sign-in.test.ts` |
| E      | A mail scanner opening links that verify, approve or delete | A confirm page unless the browser asked for the link or is signed in as the user                                                                                                                                                 | `test/email-links.test.ts`                                                                 |
| E      | Guessing the password with a stolen session                 | Tries counted per user; the tenth failure ends the session                                                                                                                                                                       | `test/password-checks.test.ts`                                                             |
| T      | Injected operators or SQL in the body                       | Every body is checked by a schema; adapters use parameters only                                                                                                                                                                  | `test/attacks/requests.test.ts`                                                            |
| E      | Setting `emailVerified`, `role` or `id` at sign-up          | Only sign-up fields are read; `emailVerified`, `id` and `role` are ignored                                                                                                                                                       | `test/attacks/requests.test.ts`                                                            |
| I      | Weak or leaked passwords                                    | Length limits, optional strength score, history and Have I Been Pwned                                                                                                                                                            | `password/*.test.ts`                                                                       |
| D      | Locking a victim out on purpose                             | Short lock, per network until five are locked; a device that signed in before has its own count, and earlier reset links keep working                                                                                            | `test/lockout-networks.test.ts`, `test/account-recovery.test.ts`                           |
| R      | Denying a sign-in happened                                  | `sign-in.failed` and session events, the audit log plugin                                                                                                                                                                        | `test/events.test.ts`                                                                      |

## Sessions and cookies

| STRIDE | Threat                                    | Control                                                                | Tests                                                            |
| ------ | ----------------------------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------- |
| S      | Forged or edited cookie                   | HMAC-SHA-256 signature, one valid encoding only                        | `test/attacks/tokens.test.ts`                                    |
| S      | Token from a stolen session table         | Only the token's hash is stored, even a re-signed hash fails           | `test/attacks/tokens.test.ts`                                    |
| S      | Replaying a cookie after sign-out         | The session row is deleted, revocation is checked on each request      | `test/attacks/tokens.test.ts`                                    |
| I      | Cookie read by scripts or over HTTP       | `HttpOnly`, `SameSite=Lax`, `Secure` and the `__Host-` prefix on HTTPS | `session/start-session.test.ts`, `cookies/cookie-header.test.ts` |
| T      | Cross-site request with the user's cookie | Origin, Referer and `Sec-Fetch-Site` checks on every state change      | `test/attacks/requests.test.ts`                                  |
| E      | Old session after a password change       | New token on password change; reset signs out every device             | `test/email-reset.test.ts`                                       |

## Email links: verify, reset, change email, delete

| STRIDE | Threat                              | Control                                                                        | Tests                           |
| ------ | ----------------------------------- | ------------------------------------------------------------------------------ | ------------------------------- |
| S      | Guessing a link                     | 256-bit random tokens, short expiry                                            | `verification/tokens.test.ts`   |
| T      | Using a link twice                  | Deleted before use, so a race cannot use it twice                              | `test/attacks/tokens.test.ts`   |
| E      | Using a verify link as a reset link | Tokens are bound to one purpose                                                | `test/attacks/tokens.test.ts`   |
| T      | Host header poisoning of the link   | `baseURL` or a trusted origin only                                             | `http/callback-url.test.ts`     |
| T      | Open redirect through `callbackURL` | Paths, `baseURL` and trusted origins only; `//`, `\` and `javascript:` refused | `test/attacks/requests.test.ts` |
| I      | Reset reveals which emails exist    | `{ status: true }` either way                                                  | `test/email-reset.test.ts`      |

## OAuth and social sign-in

| STRIDE | Threat                               | Control                                                                     | Tests                          |
| ------ | ------------------------------------ | --------------------------------------------------------------------------- | ------------------------------ |
| S      | Login CSRF or a swapped callback     | State in an encrypted cookie and a database row, used once                  | `test/social/security.test.ts` |
| S      | Stolen authorization code            | PKCE S256 for every provider, nonce for OpenID                              | `test/social/sign-in.test.ts`  |
| E      | Taking over an account by linking    | Linking needs a verified email from a trusted provider, or a signed-in user | `test/social/linking.test.ts`  |
| I      | Provider tokens from a database copy | AES-GCM encrypted at rest                                                   | `test/social/tokens.test.ts`   |

## Passwordless, passkeys and two-factor

| STRIDE | Threat                                                           | Control                                                                                                                                            |
| ------ | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| S      | Guessing a one-time code                                         | Hashed, a few attempts, then the code is deleted; ten wrong codes lock the address or number across new codes; hourly limits per recipient         |
| S      | Replaying a magic link or passkey challenge                      | Single use, deleted before it is checked                                                                                                           |
| S      | Phishing a passkey                                               | WebAuthn binds the credential to the site's origin and RP ID; `deviceType` is immutable across assertions                                          |
| S      | Spoofing passkey attestation or reusing a UV-less passkey as 2FA | Attestation verifies per-instance roots locally with cryptographic AAGUID binding; a passkey cannot satisfy a challenge after a passkey first step |
| I      | 2FA secrets or backup codes from the database                    | Secret encrypted, backup codes stored as keyed hashes                                                                                              |
| E      | Skipping the 2FA step or downgrading TOTP                        | No session exists until the challenge is passed; enrolling TOTP does not implicitly allow email OTP or SMS fallback                                |

Tests live in `packages/plugins/test` and `packages/passkey/test`.

## Organizations and permissions

| STRIDE | Threat                                     | Control                                                  |
| ------ | ------------------------------------------ | -------------------------------------------------------- |
| E      | Reaching another organization by id (IDOR) | Every call checks membership of that organization first  |
| E      | Promoting yourself or removing the owner   | Only owners manage owners, and one owner always remains  |
| E      | Unknown permission                         | Deny by default                                          |
| I      | Learning that an organization exists       | `NOT_FOUND` for outsiders, the same as for a missing one |

Tests live in `packages/plugins/test/organization`.

## Admin and impersonation

| STRIDE | Threat                                                                 | Control                                                                                                                                                        |
| ------ | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E      | A user calling admin routes                                            | Every route checks a permission; deny by default                                                                                                               |
| E      | A support admin promoting someone or acting on an admin                | Act only on weaker users, grant only roles you fully hold                                                                                                      |
| E      | Setting `role` or lifting a ban from sign-up                           | The fields are `input: false`; tested on sign-up and `/update-user`                                                                                            |
| E      | Turning off two-factor or marking a phone verified from `/update-user` | Plugin fields on `user` and `session` are closed to input unless a plugin opens one; tested                                                                    |
| E      | Ending another user's session by id (IDOR)                             | The session must belong to the named user                                                                                                                      |
| S      | A stolen admin session used for risky actions                          | Fresh session or recent second factor for roles, passwords, impersonation                                                                                      |
| T      | An admin changing a user's password or 2FA while impersonating         | Every change refused except sign-out and stop; `has-permission`, `audit-log/list`, `api-key/{list,get}` and `multi-session` also deny or exclude impersonation |
| I      | Regular users or org webhooks seeing platform admin IPs or ids         | Admin `actorId`, `sessionId`, `ipAddress` and `userAgent` are stripped from user audit/export views and organization webhooks                                  |
| S      | Impersonation that never ends                                          | Short session, never refreshed, and a new admin token on stop                                                                                                  |
| S      | A banned user signing in another way                                   | The ban is checked in the sign-in gate that every method uses                                                                                                  |
| S      | An email link skipping two-factor                                      | Auto sign-in after verification goes through the sign-in gate                                                                                                  |
| R      | An admin denying an action                                             | Every action emits an `admin.*` event with the admin as actor                                                                                                  |

Tests live in `packages/plugins/test/admin` and `packages/plugins/test/two-factor-links.test.ts`.

## Admin dashboard

| STRIDE | Threat                                                 | Control                                                                           |
| ------ | ------------------------------------------------------ | --------------------------------------------------------------------------------- |
| E      | A signed-in user opening the dashboard                 | The admin plugin's own `list-users` permission decides; `403` otherwise           |
| S      | A stolen admin session used in the dashboard           | A second factor within 15 minutes, 5 wrong codes per 15 minutes, no code reuse    |
| T      | Another site submitting a dashboard form (CSRF)        | `Origin` must be this site, plus an HMAC form token bound to the session          |
| E      | The dashboard skipping a permission check              | Every change goes through the admin route, which checks and rate-limits it        |
| T      | Script injection from a user's name or an event detail | Everything is escaped; no scripts; `default-src 'none'`; `frame-ancestors 'none'` |
| I      | A key hash or password hash on a page                  | Lists read only named fields                                                      |
| I      | A crafted `?error=` message on a trusted page          | Messages are fixed text picked by code; unknown codes get a generic line          |
| S      | An open redirect from the sign-in or sign-out button   | Both are site paths checked at start-up; action redirects stay in the dashboard   |
| D      | Deleting a user with one stray click                   | The admin types the user's email address to confirm                               |
| R      | An admin denying a dashboard action                    | The admin route writes the `admin.*` event with the admin as actor                |

Tests live in `packages/dashboard/test`.

## API keys

| STRIDE | Threat                                        | Control                                                             |
| ------ | --------------------------------------------- | ------------------------------------------------------------------- |
| I      | A copy of the database used to call the API   | Only the SHA-256 hash of each 256-bit key is stored                 |
| S      | A leaked key used for ever                    | Keys expire (90 days by default) and rotate or disable at once      |
| E      | A user giving their key more power            | Users ask only for grantable permissions; limits are server-only    |
| E      | Reading or rotating another user's key (IDOR) | Every route checks the owner; a foreign key reads as not found      |
| S      | Guessing keys through the auth server         | `verifyApiKey` is server-only; wrong and foreign keys look the same |
| D      | One key flooding the API                      | A request limit per key, and route limits on making keys            |
| E      | A banned or deleted user's key                | Verification checks the owner every time                            |
| S      | A stolen session used to mint keys            | Making and rotating a key need a recent sign-in                     |
| R      | Denying a key was made or removed             | `api-key.*` events for the audit log                                |

Tests live in `packages/plugins/test/api-key`.

## JWT, JWKS and bearer tokens

| STRIDE | Threat                                               | Control                                                                    |
| ------ | ---------------------------------------------------- | -------------------------------------------------------------------------- |
| S      | `alg: none` or an HMAC token keyed with a public key | Verifiers accept only the asymmetric algorithms of the published keys      |
| S      | A token from another app or for another API          | `iss` and `aud` are always checked; claims can't replace them              |
| I      | A database copy used to sign tokens                  | Private keys are sealed with AES-GCM under the app secret                  |
| I      | A private key published by mistake                   | The JWKS copies only the public members of each key                        |
| S      | A stolen token used for long                         | Tokens last 15 minutes by default and at most 1 day                        |
| S      | A leaked signing key used for ever                   | Keys rotate every 30 days; retired keys are dropped after the grace period |
| E      | Minting tokens over HTTP                             | `signJwt` and `verifyJwt` are server-only                                  |
| R      | An admin acting as a user hiding behind them         | Tokens made while impersonating carry an `act` claim with the admin's id   |
| S      | A raw or changed bearer token                        | The bearer value is the HMAC-signed token; anything else is refused        |
| S      | A cross-site page using a bearer token               | The Origin check still runs, and the header is off by default              |

A JWT stays valid until it expires even when its session is revoked; keep `expiresIn` short
for APIs that must react at once. Tests live in `packages/jwt/test` and
`packages/core/test/bearer.test.ts`.

## Multiple accounts and one-time tokens

| STRIDE | Threat                                                               | Control                                                                                                                                                         |
| ------ | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E      | Switching to or revoking another browser's session                   | Routes act only on sessions whose signed cookies were sent                                                                                                      |
| S      | A changed or copied device cookie                                    | HMAC signature, and the name must match the token's hash                                                                                                        |
| S      | Accounts left signed in after sign-out                               | Sign-out ends every session the browser holds                                                                                                                   |
| I      | A database copy used to redeem a one-time token                      | Only the SHA-256 hash of a 256-bit token is stored                                                                                                              |
| S      | A one-time token replayed or raced                                   | Single use: the row is deleted first, and it expires in minutes                                                                                                 |
| E      | A token outliving its session, laundering freshness, or skipping 2FA | Redeeming checks the source session is live and the user allowed, caps `maxLifetime` and freshness to the source session, and enforces two-factor when required |
| E      | An admin handing on or persisting an impersonated session            | Making a token is refused while impersonating; impersonated sessions are never written to `ms_*` cookies                                                        |

Tests live in `packages/plugins/test/multi-session.test.ts` and
`packages/plugins/test/one-time-token.test.ts`.

## Device sign-in

| STRIDE | Threat                                            | Control                                                                                                    |
| ------ | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| S      | An unknown app starting a sign-in in your name    | Only client ids listed in `clients` can ask for a code                                                     |
| I      | A database copy used to finish a sign-in          | Codes are stored only as hashes, the short user code keyed                                                 |
| S      | Guessing a user code                              | 2.5 × 10^10 codes, a 10-minute life, sign-in and a rate limit                                              |
| S      | A code redeemed twice or by another client        | The row is deleted first; a code is bound to its client                                                    |
| D      | A device polling too fast                         | `slow_down` raises the interval; the token route is rate limited                                           |
| S      | A user tricked into approving someone else's code | The page shows the app, time, address and program; codes expire in minutes. What is left is up to the user |
| E      | A stolen session approving a device to outlive it | Approving needs a recent sign-in or second factor, and a live session at pick-up                           |
| E      | An admin approving while acting as a user         | Approving is refused while impersonating; banned users get no token                                        |
| R      | Untraced device sign-ins                          | Each step is an audit event                                                                                |

Tests live in `packages/plugins/test/device-authorization.test.ts` and
`packages/plugins/test/device-authorization-flow.test.ts`.

## OpenID Connect provider

| STRIDE | Threat                                                  | Control                                                                                                                                    |
| ------ | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| S      | A stolen code used by an attacker                       | PKCE S256 is required for every client; codes last 60 seconds and work once                                                                |
| S      | A replayed code                                         | A second use ends the sign-in, even when both arrive at once. JWT access tokens still pass at APIs that check them alone until they expire |
| T      | The flow used as an open redirect                       | A wrong client or redirect URI shows an error and never redirects                                                                          |
| S      | A look-alike redirect URI                               | Exact match only; no wildcards, fragments or user info; loopback may vary port                                                             |
| S      | A mix-up between two providers                          | Every redirect carries `iss` (RFC 9207)                                                                                                    |
| S      | A stolen refresh token                                  | Rotation on every use, in one database step; reuse or another client's use revokes the family; DPoP binds it to a key                      |
| I      | A database copy used to mint tokens                     | Secrets, codes and refresh tokens are stored only as hashes                                                                                |
| S      | Guessing a client secret by timing                      | Constant-time compare against a decoy hash for unknown clients                                                                             |
| E      | A client asking for more than it was given              | Scopes are checked against the client; a refresh can only narrow them                                                                      |
| E      | Consent given by someone else or while impersonating    | Consent requests belong to their user; impersonated sessions are refused                                                                   |
| E      | Tokens that outlive a revoked app or a banned user      | Userinfo, refresh and introspection check consent and the user on every call                                                               |
| I      | One client reading another client's tokens              | Revocation acts on the caller's own tokens; introspection also on those for APIs the client runs                                           |
| D      | Self-registered apps filling the client table           | They have their own limit, unused ones make room and go after a day; 5 registrations a minute                                              |
| E      | A self-registered app skipping consent                  | It is always public, limited to the listed scopes, and the user is always asked                                                            |
| R      | Untraced token use                                      | Codes, tokens, failed client auth and refresh reuse are audit events                                                                       |
| S      | A token for one API replayed against another            | `resource` puts the API in `aud`; the resource guard refuses any other audience                                                            |
| E      | An app asking tokens for an API you don't run           | Only listed `resources` are accepted; a removed one gets no new tokens                                                                     |
| T      | A resource swapped between authorize and token          | The token route refuses a `resource` that differs from the approved one                                                                    |
| E      | Consent for one API used for another                    | Consent is kept for each app and API                                                                                                       |
| S      | A local program posing as a native app                  | Public clients on the device need the user's consent every time                                                                            |
| S      | An old session passed off as a new sign-in              | `prompt=login` and `max_age` compare the session with a sealed note of when the client asked                                               |
| I      | Metadata documents or logout URIs aimed at your network | Public hosts only, checked by DNS before each call; no redirects; size and time limits. DNS rebinding needs an egress proxy                |
| D      | Sites signing users out                                 | Logout asks first without an ID token of the session                                                                                       |
| S      | Another site acting through the open token routes       | They ignore cookies and answer CORS without credentials                                                                                    |

Tests live in `packages/jwt/test/oidc-*.test.ts` and `packages/jwt/test/resource-guard.test.ts`.

## Enterprise SSO

| STRIDE | Threat                                                       | Control                                                                     |
| ------ | ------------------------------------------------------------ | --------------------------------------------------------------------------- |
| S      | One tenant's identity provider vouching for another's users  | A provider may only sign in emails on domains its own organization verified |
| S      | Claiming a domain you don't own                              | A DNS TXT record with a random token; a domain still proved can't be taken  |
| S      | Keeping a domain after it was sold                           | Daily re-check with a grace period; whoever proves it now takes it over     |
| E      | Getting around a company's identity provider                 | `requireSso` at every sign-in method; owners keep a recorded way in         |
| S      | A pre-registered, unverified account taken over at first SSO | Linking needs the existing user's email already verified                    |
| S      | A reused provider id reaching old accounts                   | Accounts are keyed by the connection row id; deleting drops every link      |
| S      | A forged or replayed callback                                | PKCE S256, single-use state bound to the browser, signed ID token and nonce |
| E      | An identity provider making someone an owner                 | Mappings give only `assignableRoles`, which leaves out owner; owners stay   |
| I      | A database copy leaking client secrets                       | Secrets are sealed with the app secret and never returned                   |
| E      | Anyone adding domains or connections over HTTP               | The setup routes are server only                                            |
| T      | An open redirect after sign-in                               | Callback URLs are checked against the app and trusted origins               |
| D      | Hammering the sign-in and callback routes                    | Both are rate limited                                                       |
| R      | Untraced SSO changes                                         | Domain, connection and sign-in steps are audit events                       |

Tests live in `packages/plugins/test/sso-setup.test.ts`, `sso-sign-in.test.ts` and
`sso-safety.test.ts`.

## SCIM provisioning

| STRIDE | Threat                                                   | Control                                                                   |
| ------ | -------------------------------------------------------- | ------------------------------------------------------------------------- |
| S      | A stolen or guessed SCIM token                           | 256-bit random tokens, stored as SHA-256 hashes, with expiry and deletion |
| I      | Probing which tokens or users exist                      | One 401 for every bad token; another organization's user is a 404         |
| E      | One company's directory managing another company's users | Lookups are scoped to the token's organization; emails need its domains   |
| S      | Adopting an account someone pre-registered               | Only accounts with a verified email are linked                            |
| E      | A directory making someone an owner or removing one      | `defaultRole` can't be owner; deleting an owner keeps the membership      |
| E      | A group granting more than intended                      | Only listed `groupRoles` change roles; owner roles are refused and kept   |
| E      | A group pulling in another organization's users          | Members must be users of the same organization's directory                |
| S      | Moving an account to an attacker's mailbox               | Email changes are off by default, and checked against verified domains    |
| E      | A deactivated user still signed in                       | Sessions end at once, and a sign-in gate refuses every method             |
| D      | Floods of SCIM calls or huge patches                     | Rate limit on `/scim/v2/*`, 50 operations per patch, 100 users per page   |
| E      | Making tokens over HTTP                                  | The token routes are server only                                          |
| R      | Untraced directory changes                               | Every token and user change is an audit event                             |

Tests live in `packages/plugins/test/scim/`.

## Self-service SSO setup portal

| STRIDE | Threat                                                  | Control                                                                     |
| ------ | ------------------------------------------------------- | --------------------------------------------------------------------------- |
| E      | A leaked setup link switching on an attacker's provider | Connections start off and SCIM tokens start expired until an admin approves |
| S      | A stolen or guessed setup link                          | 256-bit random tokens, stored as hashes, that expire, revoke and finish     |
| E      | A removed admin's link still working                    | A link stops when the admin who made it loses the admin role                |
| E      | A link reaching another organization                    | The organization comes from the link; a body `organizationId` is ignored    |
| T      | A link changing connections it didn't make              | Only its own pending connections can change; nothing can be deleted         |
| I      | Probing which links exist                               | One 401 for every bad link; no-store and no-referrer on every answer        |
| I      | The server fetching internal addresses as an issuer     | https only, default port, public host names, optional `issuerHosts` list    |
| I      | Links in logs or Referer headers                        | The token sits after `#` in the URL and travels in the Authorization header |
| D      | Floods of portal calls                                  | Rate limits on both route groups and 3 live links per organization          |
| R      | Untraced setup changes                                  | Every portal step, approval and revocation is an audit event                |

Tests live in `packages/plugins/test/setup-portal/`.

## Webhooks

| STRIDE | Threat                                                | Control                                                                                                                                               |
| ------ | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| S      | A forged request to a receiver                        | HMAC-SHA-256 over id, timestamp and body; constant-time checks                                                                                        |
| T      | A captured request replayed later                     | Timestamps older than 5 minutes are refused; the same `webhook-id` repeats                                                                            |
| I      | The server posting to internal addresses (SSRF)       | Public https host names only, checked on save and on send; no redirects                                                                               |
| I      | DNS pointing a public name at a private address       | The host is looked up before each send, and a private address is refused. A record that changes between the two (DNS rebinding) needs an egress proxy |
| I      | Secrets read from the database                        | AES-GCM encrypted with the auth secret, shown once, prefix only afterwards                                                                            |
| I      | Personal data sent to third parties                   | Client IP and user agent left out unless `includeClientInfo` is set                                                                                   |
| I      | A receiver's answer leaking into logs or the database | The body is discarded unread; only the status and a short reason are stored                                                                           |
| E      | One organization reading or changing another's hooks  | Every route matches the endpoint's organization; server-only routes                                                                                   |
| D      | A slow or failing receiver blocking sign-in           | Sent in the background with a timeout; failures retry on a schedule                                                                                   |
| D      | One delivery sent twice by two workers                | Each attempt claims the row with a version check before it sends                                                                                      |
| R      | A changed endpoint nobody can explain                 | Every change emits a `webhook.*` event with who asked for it                                                                                          |
| D      | Other tenants' endpoints crowding one out             | Endpoints are read per organization, without a shared limit                                                                                           |
| R      | Losing track of failed deliveries                     | Dead deliveries stay listed, with attempts and the last reason, for replay                                                                            |

Tests live in `packages/plugins/test/webhooks/`.

## Stripe billing

| STRIDE | Threat                                                                      | Control                                                                                                                                    |
| ------ | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| S      | A forged webhook granting a plan                                            | HMAC-SHA-256 over the exact body, `v1` signatures only, five minutes at most                                                               |
| T      | Old, repeated or reordered events                                           | Events only trigger a fresh read from Stripe; each is handled once under a lease-guarded claim                                             |
| E      | Managing another user's or organization's billing                           | Own account, or a membership that `authorizeOrganization` accepts                                                                          |
| E      | The browser deciding what a plan allows                                     | Entitlements are read on the server; prices come from the options, by name, and unconfigured Stripe prices never grant active entitlements |
| E      | Changing plans while `past_due` or stretching a free trial onto a paid tier | Plan changes are refused while `past_due`; trial upgrades end the trial immediately with `payment_behavior=error_if_incomplete`            |
| I      | The API key or card details in logs                                         | Only Stripe's error code is logged; the key goes to `api.stripe.com` alone                                                                 |
| T      | A checkout or portal link that returns to evil.com                          | Return addresses must be on this app or a trusted origin                                                                                   |
| D      | Billing goes on for a deleted account                                       | Subscriptions are cancelled inside the deletion, which fails if Stripe does                                                                |

Tests live in `packages/stripe/test/`.

## Email templates and senders

| STRIDE | Threat                                                    | Control                                                                          |
| ------ | --------------------------------------------------------- | -------------------------------------------------------------------------------- |
| T      | A name or organization name injecting HTML into an email  | Values are cleaned, cut to 120 characters and HTML-escaped; tests cover payloads |
| T      | A line break in a value adding `Bcc:` or other headers    | Line breaks and control characters are removed; senders refuse them anyway       |
| S      | Reversed text hiding a fake link (bidi override)          | Bidirectional override characters are removed from every value                   |
| S      | An email linking to an attacker's site                    | https only, no user name or password; `trustedOrigins` refuses any other origin  |
| E      | A sender used to email a list or to set `Bcc`             | One recipient per message; `To`, `Cc`, `Bcc`, `From` and similar can't be set    |
| I      | Probing which addresses have accounts through send errors | Over the per-address cap emails are dropped quietly, never refused               |
| D      | Flooding one inbox through sign-in or reset forms         | `limitPerRecipient`, on top of the endpoint rate limits                          |
| I      | API keys or provider replies leaking into errors and logs | Errors carry the provider name and status only; bodies are never read            |
| I      | A redirect sending the API key to another host            | HTTP senders use `redirect: 'manual'` and treat a redirect as a failure          |

Tests live in `packages/email-templates/test/`.

## Prebuilt UI

| STRIDE | Threat                                                                           | Control                                                                                                                                                                         |
| ------ | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S      | A `?next=` link sending people to an attacker's site after sign-in               | `safeRedirect` allows same-origin paths and listed origins only; `//`, `/\\`, control characters and user names fall back                                                       |
| T      | Script in a link, wording or theme value                                         | Links refuse `javascript:` and protocol-relative targets; wording renders as text; unsafe theme values are dropped                                                              |
| I      | Server error text or stack traces shown on screen                                | Errors become message keys; raw messages never reach state                                                                                                                      |
| I      | Telling whether an account exists                                                | Forgot-password and resend screens show the same notice either way                                                                                                              |
| I      | Passwords and codes left in memory or the DOM                                    | They are cleared once used, and a wrong code is cleared                                                                                                                         |
| D      | Resend buttons flooding an inbox                                                 | 30 to 60 second waits on top of the server's rate limits                                                                                                                        |
| T      | Double submits or a late answer replacing a newer state                          | One request at a time; answers after `reset()` are ignored                                                                                                                      |
| E      | A strict CSP blocking or bypassed by the built-in styles                         | The `<style>` tag takes a `nonce`, or `unstyled` leaves it out                                                                                                                  |
| D      | Locking yourself out from settings                                               | The current session can't be revoked from the list; the last sign-in method can't be unlinked                                                                                   |
| T      | One stray tap signing out devices or removing a passkey                          | Destructive actions need a second press; deletion needs a typed confirmation word                                                                                               |
| I      | TOTP secret or backup codes kept after setup                                     | Held only in memory, the `otpauth://` link is checked, and both are cleared when the step ends                                                                                  |
| S      | Linking a provider sends people to a non-https or forged address                 | Provider ids are checked and only `https` addresses from the server are opened                                                                                                  |
| T      | Script in a stored user agent shown in the devices list                          | Device names come from a fixed table; the raw agent text is never rendered                                                                                                      |
| E      | Changing roles or removing members without permission (IDOR)                     | The server checks membership and permission on every request; the screens only hide buttons                                                                                     |
| T      | A forged role or id sent from the screen                                         | Roles must come from the offered list and ids must match an id pattern before sending                                                                                           |
| S      | A forged or reused invitation link                                               | Malformed ids make no request; only pending invitations for the signed-in email can be accepted on the server                                                                   |
| I      | An API key secret left in memory or shown again                                  | Shown once on its own step, never kept in list state, dropped on "I copied the key"; lists show only the first characters                                                       |
| T      | Script or tracking in an organization logo or avatar                             | Only plain `https` pictures render, with `no-referrer`; anything else falls back to initials                                                                                    |
| T      | A second framework's screens drifting from the first's security rules            | The theme filter, safe-link check and stylesheet live once in `ui-core`; parity tests check Vue, Solid, Svelte and Angular render the same markup as React                      |
| T      | A React Native link or picture opening an unsafe address                         | Links inside the app go only through `onNavigate`; outside links open through `Linking` only when `https`; pictures load only from `https`; theme values pass the shared filter |
| T      | `npx @authward/cli ui add` writing outside the project or through a planted link | The folder must be inside the project, screen names come from a fixed list, links are refused, and existing files are kept unless `--overwrite`                                 |
| S      | Copied screens coming from a global or `NODE_PATH` install                       | The CLI reads only the project's own `node_modules`, walking up like Node does                                                                                                  |

Tests live in `packages/ui-core/test/`, `packages/react-ui/test/`, `packages/vue-ui/test/`, `packages/solid-ui/test/`, `packages/svelte-ui/test/`, `packages/angular-ui/test/`, `packages/native-ui/test/` and `packages/cli/test/ui.test.ts`.

## Machine-to-machine clients

| STRIDE | Threat                                      | Control                                                                               |
| ------ | ------------------------------------------- | ------------------------------------------------------------------------------------- |
| I      | A database copy used to sign in as a client | Only the SHA-256 hash of a 256-bit secret is stored                                   |
| S      | Guessing secrets or probing for client ids  | Constant-time check, one `invalid_client` answer, and a rate limit                    |
| E      | A client asking for more than it was given  | Scopes must be held by the client and listed in the options                           |
| E      | A client token read as a user               | Tokens carry `token_use: 'client'` and no user claims                                 |
| E      | Making or changing clients over HTTP        | Management routes are server-only and capped by `maximumClients`                      |
| S      | A leaked secret kept in use                 | Rotation (without `overlap`) and disabling take effect at once; tokens last 5 minutes |
| R      | Untraced client activity                    | Creation, changes, failed sign-ins and issued tokens are audit events                 |

Tests live in `packages/jwt/test/clients-token.test.ts` and
`packages/jwt/test/clients-manage.test.ts`.

## Account self-service

| STRIDE | Threat                                                   | Control                                                                    |
| ------ | -------------------------------------------------------- | -------------------------------------------------------------------------- |
| S      | A stolen session moving the account to the thief's inbox | The current, verified address must approve the change by a single-use link |
| T      | An old approval link used after the address changed      | The link is bound to the current address and stops working when it changes |
| D      | A deletion done in a hurry or by someone else            | Optional grace period: sessions end, the owner can sign in and cancel      |
| E      | Removing accounts over HTTP                              | `purgeExpired` is server-only                                              |

Tests live in `packages/core/test/self-service.test.ts`.

## Setup CLI and AI agent skills

| STRIDE | Threat                                                    | Control                                                                                                                              |
| ------ | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| I      | `AUTH_SECRET` committed to git                            | `init` writes it only to an env file that `.gitignore` already ignores, with mode 0600                                               |
| T      | A planted symlink making `init` write outside the project | Every write checks the path stays inside the project and that no part of it is a symlink                                             |
| T      | `init` overwriting a file of yours                        | New files use exclusive create. Editing a recognized SvelteKit hook requires a reviewed diff, explicit approval, recheck and backup. |
| E      | Shell injection through package names or flags            | Package names come from a fixed list; flags are checked against fixed choices; no shell except on Windows, with fixed arguments      |
| T      | A tampered package shipping a hostile skill               | Only regular Markdown files under 256 KB with a matching `name` are copied; nothing runs at install time                             |
| R      | A CI job hanging on a question                            | Without a terminal, `init` stops and asks for `--yes`                                                                                |

Tests live in `packages/cli/test/init.test.ts`, `init-questions.test.ts` and `skills.test.ts`.

## Secrets, logs and the supply chain

- The secret must be 32+ characters, varied and not a placeholder, or start-up fails.
- Rotate it as planned with `previousSecrets` and `npx @authward/cli reseal`, without signing anyone out. A
  leaked secret is never listed there: replacing it signs everyone out, which is the point.
- Logs and errors never include passwords, tokens, codes, cookies or hashes: the logger
  redacts them, and error bodies hold only a code and a message.
- CI scans every commit for secrets with gitleaks and audits dependencies for known
  vulnerabilities. Lock files are frozen in CI.
- Line breaks and control characters in log text are escaped, so a request can't forge a
  log line. Every `403` is logged with its route, so probing for other users' data shows up.

## Threats that span several flows

| Threat                                                             | Control                                                                                                                                         | Test                                  |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| Offline cracking of a stolen password table                        | scrypt at an OWASP setting, rehash on sign-in when the cost rises                                                                               | `password/hasher.test.ts`             |
| Common or personal passwords                                       | Common-password list and context words refused by default                                                                                       | `password/check-new-password.test.ts` |
| Cookie tossing from a subdomain                                    | `__Host-` cookie prefix on HTTPS                                                                                                                | `cookies/auth-cookies.test.ts`        |
| OAuth mix-up between providers                                     | RFC 9207 `iss` check on the callback                                                                                                            | `test/social/security.test.ts`        |
| A session kept alive forever by activity                           | `maxLifetime`, 30 days by default                                                                                                               | `session/session-manager.test.ts`     |
| A stolen session signing the owner out                             | Ending another session, or all others, needs a fresh sign-in or the password. `/revoke-sessions` needs neither, and ends the stolen session too | `test/session-revoke.test.ts`         |
| Log forging                                                        | Control characters escaped                                                                                                                      | `logger/logger.test.ts`               |
| A self-registered client getting refresh tokens it never asked for | `offline_access` only with the `refresh_token` grant                                                                                            | `jwt/test/oidc-register.test.ts`      |
| Parser and token tampering                                         | Fuzzing of request parsing, cookies and tokens                                                                                                  | `test/fuzz/parsers.test.ts`           |

The full requirement-by-requirement check is in [asvs.md](asvs.md).

## Known limits

- When `emailAndPassword.requireEmailVerification` is enabled, `POST /sign-in/email` returns
  `403 EMAIL_NOT_VERIFIED` only when the supplied password matches an existing unverified account
  so the UI can offer a resend-verification flow; sign-up, password reset and wrong-password
  responses remain uniform.
- With the optional [cookie cache](../api/sessions.md#cookie-cache), a revoked session works until the
  cached cookie expires, 5 minutes by default. The cache is off unless you turn it on.
- On a runtime without its own scrypt, password hashing uses a TypeScript version. It is slower, which
  helps an attacker more than you.
- The check that keeps requests out of private networks looks a host up before each request. A record
  that changes in between (DNS rebinding) can pass, unless an egress proxy blocks those networks.
- Codes by SMS depend on the phone network and your SMS service. They are weaker than the other factors.

## Outbound calls

Authward sends no telemetry of its own. Your server calls these addresses, each only when you use
the feature. Allow them if you restrict outbound traffic.

| Feature                                       | Address                                                            | What is sent                                        |
| --------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------- |
| Social sign-in and enterprise SSO             | The provider's own endpoints                                       | The code, client credentials and tokens             |
| Webhooks                                      | The endpoint's public https URL                                    | The signed event                                    |
| OpenID Connect provider                       | An app's logout URL or client metadata URL                         | A logout token, or nothing                          |
| Host lookups for SSO, webhooks and those apps | Your system's DNS, or `cloudflare-dns.com` on runtimes without one | The host name                                       |
| SSO domain verification                       | `cloudflare-dns.com`, unless you pass your own lookup              | The domain name                                     |
| Breached password check                       | `api.pwnedpasswords.com`                                           | The first 5 characters of the password's SHA-1 hash |
| Captcha                                       | The captcha service you chose                                      | The captcha token, and the client IP when known     |
| Emails and text messages                      | The service you chose, such as Resend or Twilio                    | The address and the message                         |
| Stripe billing                                | `api.stripe.com`                                                   | Customer and subscription data                      |

## What the app must still do

- Set `baseURL` and serve the app over HTTPS.
- Name the real client IP header in `advanced.ipAddressHeaders`. Without one, per-IP rate
  limits use the address that connected, when the adapter passes it on, or else one looser limit
  shared by everyone on sign-in paths; a warning is logged.
- Use database or secondary storage for limits and lockout on serverless.
- Keep the secret in a secret manager, never in the repository.
- Report problems privately, as [SECURITY.md](../../SECURITY.md) explains.
