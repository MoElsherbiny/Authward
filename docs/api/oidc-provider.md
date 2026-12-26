# OpenID Connect provider

Turn your app into a sign-in provider for other apps, like "Sign in with Google" but for your
own users. The `oidcProvider` option of `jwt()` adds OAuth 2.1 and OpenID Connect routes: the
authorization code flow with PKCE, ID tokens, a userinfo route, refresh tokens, revocation,
introspection, logout, discovery and, if you turn them on, client metadata documents and dynamic
registration for AI agents and MCP clients.

```ts
import { createAuth } from '@authward/core'
import { jwt } from '@authward/jwt'

export const auth = createAuth({
  // ...
  baseURL: 'https://example.com',
  plugins: [
    jwt({
      oidcProvider: {
        loginPage: '/sign-in',
        consentPage: '/consent',
        scopes: ['notes:read'],
      },
    }),
  ],
})
```

Then update your database with `npx @authward/cli generate` (Drizzle, Prisma or SQL) or
`npx @authward/cli migrate` (Kysely). It adds the `jwks` table and seven that start
with `oidc`.

To let a first app in:

1. Turn the provider on, as above.
2. Have a [sign-in page](#your-sign-in-page) that sends people back to `callbackURL`, and a
   [consent page](#your-consent-page). The [prebuilt UI](ui.md#hosted-pages) has both.
3. [Add a client](#clients) for the app.
4. Give the app's developers the issuer, the client id, the secret if it has one, and the scopes. Any
   OpenID Connect library finds the rest from the issuer.

## Issuer and discovery

The issuer is `baseURL` plus your `basePath`, here `https://example.com/api/auth`. That is where
`GET /.well-known/openid-configuration` and `GET /.well-known/oauth-authorization-server` are
served, so OpenID Connect clients find them without more work. Set `issuer` on `jwt()` for
another one: it must be an `https` URL with no query or fragment.

The tokens `jwt()` makes for your own services use the same issuer. If you add the provider to an
app that already uses them, change `issuer` in [their
verifiers](jwt.md#checking-tokens-on-another-service) too.

Some OAuth and MCP clients look at the root of the site first. Serve the documents there too,
in front of your other routes:

```ts
import { wellKnownHandler } from '@authward/jwt'

const wellKnown = wellKnownHandler(auth)

export default {
  async fetch(request: Request): Promise<Response> {
    return (await wellKnown(request)) ?? app.fetch(request)
  },
}
```

It answers `/.well-known/openid-configuration` and `/.well-known/oauth-authorization-server`,
alone or with your `basePath` after them, and gives `null` for everything else.

## Clients

Add clients from your server or admin tools. These routes are server-only: no browser can call
them.

```ts
const { client, clientSecret } = await auth.api.createOidcClient({
  body: {
    name: 'Notes app',
    type: 'confidential', // or 'public' for a SPA, mobile or desktop app
    redirectURIs: ['https://notes.example.org/callback'],
    scopes: ['openid', 'profile', 'email', 'offline_access', 'notes:read'],
  },
})
// clientSecret is shown once. Only its hash is stored.
```

| Field                    | What it does                                                                                                |
| ------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `name`                   | Shown on the consent page                                                                                   |
| `type`                   | `confidential` proves itself; `public` relies on PKCE alone                                                 |
| `redirectURIs`           | Where codes may be sent. Up to 10                                                                           |
| `scopes`                 | The most the client may ask for                                                                             |
| `postLogoutRedirectURIs` | Where the user may be sent after logout                                                                     |
| `backchannelLogoutURI`   | Called when a user's session ends (see [Logout](#logout))                                                   |
| `idTokenAlgorithm`       | `RS256`, `ES256` or `EdDSA` for its ID tokens. Default the `jwt()` `algorithm`                              |
| `jwks`                   | The client's public keys. It then uses `private_key_jwt` and gets no secret                                 |
| `introspects`            | The APIs this client runs, whose tokens it may introspect. `redirectURIs` and `scopes` may be left out then |
| `skipConsent`            | Only for your own first-party apps: the user is never asked                                                 |

- A confidential client sends its secret (`agos_...`) with HTTP Basic or in the form body, or a
  signed assertion (`private_key_jwt`), never two of them.
- Redirect URIs must match exactly. They must be `https`, or `http` on `localhost`, `127.0.0.1`
  or `[::1]`. A loopback IP may use any port, as native apps need
  ([RFC 8252](https://www.rfc-editor.org/rfc/rfc8252)). Public clients may also use a private-use
  scheme with a dot, such as `com.example.notes:/callback`, or one listed in `appSchemes`.
  Wildcards, fragments and user info are refused.
- **ID token algorithm:** the default is ES256. A client that only knows RS256, the default in
  the OpenID Connect registration spec, needs `idTokenAlgorithm: 'RS256'`. Access tokens always
  use the `jwt()` algorithm.
- `rotateOidcClientSecret({ body: { clientId, overlap } })` gives a new secret. The old one stops
  at once, or after `overlap` seconds, up to a week.
- `updateOidcClient`, `deleteOidcClient` and `listOidcClients` manage clients. Disabling a client,
  changing its scopes or deleting it cuts off every code, consent and refresh token it had.

## The flow

1. The app sends the browser to `GET /oidc/authorize` with `response_type=code`, `client_id`,
   `redirect_uri`, `scope`, `state`, `nonce`, `code_challenge` and `code_challenge_method=S256`.
   It may post them as a form instead.
2. A signed-out user goes to `loginPage?callbackURL=...`. Send them back to that URL after they
   sign in. See [Your sign-in page](#your-sign-in-page).
3. If the user has not agreed yet, they go to `consentPage?consent_request=...`. See
   [Your consent page](#your-consent-page).
4. The app gets `code`, `state` and `iss` at its redirect URI, checks `state` and `iss`, and posts a
   form to `POST /oidc/token` with `grant_type=authorization_code`, `code`, `redirect_uri` and
   `code_verifier`.
5. It gets `access_token`, `id_token` (with `openid`) and `refresh_token` (with
   `offline_access`).

The app can add these parameters to the first step:

| Parameter       | What it does                                                                  |
| --------------- | ----------------------------------------------------------------------------- |
| `prompt`        | Which pages to show. See below                                                |
| `max_age`       | Needs a new sign-in when the last one is older than this many seconds         |
| `id_token_hint` | An earlier ID token. Another user than the one it names must sign in again    |
| `login_hint`    | Passed on to your sign-in page                                                |
| `resource`      | The API the token is for ([RFC 8707](https://www.rfc-editor.org/rfc/rfc8707)) |
| `dpop_jkt`      | Ties the code to a DPoP key                                                   |
| `request_uri`   | Only one that `POST /oidc/par` gave out                                       |

`prompt` takes one value, or several separated by spaces:

- `none`, only on its own: show no page, and answer `login_required` or `consent_required` instead.
- `login` or `select_account`: the user must sign in again.
- `consent`: ask the user to agree again.

### What the sign-in proved

`acr_values` asks for nothing by itself. The ID token's `acr` says what happened:
`urn:authward:acr:mfa` when a second factor was checked, else `urn:authward:acr:single`. `amr`
lists the methods with a registered name, such as `pwd`, `otp` and `mfa`. Both are left out when
the session did not come from a sign-in, such as right after sign-up.

### Routes

| Route                         | Who calls it           | What it does                                                                     |
| ----------------------------- | ---------------------- | -------------------------------------------------------------------------------- |
| `GET`, `POST /oidc/authorize` | The user's browser     | Starts the flow                                                                  |
| `POST /oidc/par`              | The client (form body) | Takes the request ahead ([RFC 9126](https://www.rfc-editor.org/rfc/rfc9126))     |
| `GET /oidc/consent`           | Your consent page      | What the user is asked to agree to                                               |
| `POST /oidc/consent`          | Your consent page      | The user's answer                                                                |
| `POST /oidc/token`            | The client (form body) | Codes, refresh tokens and machine secrets for tokens                             |
| `GET`, `POST /oidc/userinfo`  | The client             | Claims the scopes allow                                                          |
| `POST /oidc/revoke`           | The client (form body) | Ends a sign-in ([RFC 7009](https://www.rfc-editor.org/rfc/rfc7009))              |
| `POST /oidc/introspect`       | A confidential client  | Is this token live ([RFC 7662](https://www.rfc-editor.org/rfc/rfc7662))          |
| `GET`, `POST /oidc/logout`    | The user's browser     | Signs the user out for an app                                                    |
| `GET /oidc/logout/confirm`    | Your logout page       | Which app asks                                                                   |
| `POST /oidc/logout/confirm`   | Your logout page       | The user agreed                                                                  |
| `POST /oidc/register`         | Any app, when on       | Dynamic client registration ([RFC 7591](https://www.rfc-editor.org/rfc/rfc7591)) |
| `GET /oidc/consents`          | The signed-in user     | The apps they let in                                                             |
| `POST /oidc/consents/revoke`  | The signed-in user     | Takes an app's access away, at once                                              |

## Your sign-in page

It gets these query parameters:

- `callbackURL`: where to send the browser after the sign-in, unchanged.
- `prompt=login`: the app wants a new sign-in although the user is signed in. Show the form, and
  don't forward the user. If they come back with the old session, the app gets `login_required`.
- `login_hint`: who the app thinks the user is, often an email. It comes from the app, so only
  use it to fill in the form.

## Your consent page

The [prebuilt UI](ui.md#hosted-pages) has this page: `Consent`, or the hosted page `consent`. To
build your own:

The page gets `consent_request` in its query. Both calls need the user's session cookie, and work
only for the user who started the request, for 10 minutes. An impersonated session gets 403.

Read the request with `GET /oidc/consent?consent_request=<id>`:

```json
{
  "clientId": "agoc_...",
  "clientName": "Notes app",
  "verified": true,
  "clientOrigin": "server",
  "clientHost": null,
  "scopes": ["openid", "notes:read"],
  "resource": "https://api.example.com/notes",
  "redirectOrigin": "https://notes.example.org",
  "redirectKind": "web",
  "expiresAt": "2026-12-24T10:10:00.000Z"
}
```

| Field            | Type                              | What to show                                                                    |
| ---------------- | --------------------------------- | ------------------------------------------------------------------------------- |
| `clientId`       | string                            | The app's id. A URL for a metadata document                                     |
| `clientName`     | string                            | The app's name                                                                  |
| `verified`       | boolean                           | `false` for an app you did not add. Warn: the name is only what it calls itself |
| `clientOrigin`   | `server`, `dynamic` or `metadata` | Added by you, registered itself, or known by its metadata document              |
| `clientHost`     | string or `null`                  | The host that vouches for the app, when `clientOrigin` is `metadata`. Show it   |
| `scopes`         | string[]                          | What it asks for                                                                |
| `resource`       | string or `null`                  | The API the token is for                                                        |
| `redirectOrigin` | string                            | Where the user goes next: a site, or an app's scheme such as `com.example.app:` |
| `redirectKind`   | `web`, `loopback` or `app`        | `loopback` and `app` mean "a program on this device": warn that any could ask   |
| `expiresAt`      | ISO date                          | When the request stops working                                                  |

Answer with `POST /oidc/consent` and a JSON body:

```json
{ "consentRequest": "<id>", "accept": true }
```

Both answers give 200 with `{ "redirectTo": "https://..." }`. Send the browser there, also after a
no: it tells the app. A request works once.

| Error              | Status | When                                                                                               |
| ------------------ | ------ | -------------------------------------------------------------------------------------------------- |
| `UNAUTHORIZED`     | 401    | Nobody is signed in                                                                                |
| `INVALID_TOKEN`    | 400    | Wrong, used, expired or someone else's request, or the app changed since                           |
| `STEP_UP_REQUIRED` | 403    | `twoFactor({ stepUp: true })` is on and the user must confirm with a code first, for a yes or a no |
| `FORBIDDEN`        | 403    | An admin is acting as the user                                                                     |

Consent is kept for each app and API. The same scopes for another `resource` are asked again. A
public app that is a program on the user's device (`loopback` or `app`) is asked every time, since
any program can pose as it, and it can not have `skipConsent`.

For an "apps with access" page, `GET /oidc/consents` gives
`{ consents: [{ clientId, clientName, scopes, resources, verified, grantedAt }] }`, one entry per
app, and `POST /oidc/consents/revoke` takes `{ clientId }` and answers `{ status: true }`.

## Logout

An app sends the browser to `GET /oidc/logout`
([RP-Initiated Logout](https://openid.net/specs/openid-connect-rpinitiated-1_0.html)) with
`id_token_hint`, and `post_logout_redirect_uri` and `state` if the user should come back. The
address must be one of the client's `postLogoutRedirectURIs`, and `client_id` or an
`id_token_hint` must name the client.

With an ID token of the current session, the user is signed out at once. Any other request asks
first, because every site can link here. A plain page is built in. For your own, set
`logoutPage`. It gets `logout_request` in its query:

- `GET /oidc/logout/confirm?logout_request=...` gives `{ clientName, redirectOrigin }`, both
  possibly `null`.
- `POST /oidc/logout/confirm` with `{ logout_request }` signs out and gives `{ redirectTo }`.

A client with a `backchannelLogoutURI` is told when a session of a user it was signed in through
ends, for whatever reason
([Back-Channel Logout](https://openid.net/specs/openid-connect-backchannel-1_0.html)). It gets a
form with `logout_token`: a JWT with `typ: logout+jwt`, signed like its ID tokens, that lasts two
minutes and has `sub` and the `sid` of the ID tokens it got.

- Each app gets one try of 5 seconds. A failure emits `oidc.logout-failed`. Set
  `advanced.waitUntil` so the user does not wait for it.
- The URL must be public `https`, or on a host in `internalHosts`. Its address is looked up before
  each call.
- A session that just runs out ends without an event, so no app is told.
- Refresh tokens live on after a logout, as `offline_access` means. They end when the user resets
  their password, is banned, has all sessions ended by an admin, is turned off by their company's
  directory, asks to delete their account, or takes the app's access away.

## Tokens

- **Access token:** a JWT with `client_id`, `scope`, `auth_time`, `acr`, `grant_id` and
  `token_use: 'oidc'`. `aud` is the `resource`, or the `jwt()` audience. Other services check it
  with the JWKS. Userinfo and introspection also check that the user can still sign in and still
  lets the app in.
- **ID token:** `aud` is the client id, with `azp`, `nonce`, `auth_time`, `acr`, `amr`, `sid`,
  `at_hash` and the claims of `profile` and `email`. It lasts `idTokenExpiresIn` (default 10
  minutes).
- **Refresh token:** opaque and stored only as a hash. Each use gives a new one. Using an old one
  again, or one from another client, revokes the whole family. A family ends
  `refreshTokenExpiresIn` after the first sign-in (default 30 days), however often it is used.
  A `scope` on a refresh narrows that one answer: the next refresh can ask for everything granted
  again. Scopes and APIs you took off the provider or the client are left out.

A revoked access token fails at `/oidc/userinfo` and `/oidc/introspect` at once. A service that
checks the JWT on its own takes it until it expires, so keep `accessTokenExpiresIn` short.

### Your own claims and rules

```ts
jwt({
  oidcProvider: {
    loginPage: '/sign-in',
    consentPage: '/consent',
    authorize: ({ user, client }) => client.name !== 'Payroll' || user.role === 'admin',
    getIdTokenClaims: ({ user }) => ({ roles: [user.role] }),
    getAccessTokenClaims: async ({ user }) => ({ tenant: await tenantOf(user.id) }),
    claimsSupported: ['roles'],
  },
})
```

`authorize` is asked on every sign-in and refresh. A no gives the app `access_denied`, or ends its
refresh tokens. The claim callbacks can not replace claims the provider sets, such as `sub`,
`scope` or `acr`.

### Asking about tokens

A client can introspect its own tokens. An API can introspect the tokens meant for it, from every
client and machine client, when its own confidential client lists it:

```ts
await auth.api.createOidcClient({
  body: { name: 'Notes API', type: 'confidential', introspects: ['https://api.example.com/notes'] },
})
```

## Browser apps on other sites

Discovery, `/jwks`, `/oidc/token`, `/oidc/par`, `/oidc/userinfo`, `/oidc/revoke`,
`/oidc/introspect` and `/oidc/register` answer every site with `Access-Control-Allow-Origin: *`,
preflights included. They ignore cookies, so a site gets nothing it has no code or token for. You
don't need to add an app to `trustedOrigins`, and should not: that also lets it act on your
users' sessions. If your framework or proxy adds CORS headers of its own, leave these routes out,
and let `OPTIONS` requests through.

## Pushed requests and DPoP

- **PAR:** a client posts its authorization parameters to `POST /oidc/par` with its credentials,
  gets `{ request_uri, expires_in }`, and sends the browser to
  `/oidc/authorize?client_id=...&request_uri=...`. A `request_uri` lasts 10 minutes, so the user
  can sign in on the way, and works once.
- **DPoP** ([RFC 9449](https://www.rfc-editor.org/rfc/rfc9449)): send a `DPoP` proof to the token
  route and the access token is bound to its key (`cnf.jkt`, `token_type: DPoP`). A public
  client's refresh token is bound too. `/oidc/userinfo` and `createResourceGuard()` then ask for a
  proof, each one once. Proofs may be 60 seconds off. Server nonces are not used.

## Client metadata documents

```ts
// pages = { loginPage: '/sign-in', consentPage: '/consent' }
jwt({ oidcProvider: { ...pages, clientIdMetadata: { scopes: ['openid', 'notes:read'] } } })
```

An app can then use the `https` URL of a JSON document about itself as its `client_id`, with no
registration
([draft](https://datatracker.ietf.org/doc/draft-ietf-oauth-client-id-metadata-document/)). This is
how current MCP clients identify themselves. The server fetches the document, checks that its
`client_id` is that very URL, and keeps a copy for as long as its cache headers say, from 5
minutes to a day.

- The user is always asked, and the page gets the document's host in `clientHost`.
- Only public hosts on the default port are fetched, after a DNS check. Redirects are not
  followed, and documents over 5 kilobytes or URLs over 255 characters are refused.
- `allowedHosts` limits who may use this.
- The app is public, or uses `private_key_jwt` with keys in `jwks` or at `jwks_uri`. It gets
  `offline_access` only when `grant_types` has `refresh_token`.

## Dynamic registration

```ts
jwt({ oidcProvider: { ...pages, dynamicRegistration: { scopes: ['openid', 'profile'] } } })
```

`POST /oidc/register` lets an app add itself, as older MCP clients do. It always becomes a public
client with the scopes you list, and the user is always asked to agree. Redirect URIs it may not
use are left out, and the answer says which were kept.

- `allow({ name, redirectURIs, scopes, headers })` decides who may register, for example by an
  initial access token in `Authorization`.
- An app nobody signed in to is dropped after a day. One in use is kept until 30 days after its
  last refresh token could have ended.
- Self-registered apps have their own `maximumClients` limit. When it is reached, the oldest unused
  one makes room, so a flood can not lock out new apps for good, nor ever your own clients.
- Registration is limited to 5 a minute for each IP address.
- An app gets `offline_access`, and so refresh tokens, only when it asks for the `refresh_token`
  grant in `grant_types`.

## Options

| Option                  | Default         | What it does                                                               |
| ----------------------- | --------------- | -------------------------------------------------------------------------- |
| `loginPage`             | required        | Where signed-out users go. A path or `https` URL                           |
| `consentPage`           | required        | Your consent page. A path or `https` URL                                   |
| `logoutPage`            | a built-in page | Your "Sign out?" page                                                      |
| `scopes`                | `[]`            | Your own scopes, besides `openid`, `profile`, `email` and `offline_access` |
| `accessTokenExpiresIn`  | `jwt` lifetime  | Seconds. 30 up to the `jwt()` lifetime                                     |
| `idTokenExpiresIn`      | `600`           | Seconds. 60 to one day, and not over the `jwt()` `gracePeriod`             |
| `refreshTokenExpiresIn` | 30 days         | Seconds. One hour to one year                                              |
| `resources`             | `[]`            | APIs that apps may ask tokens for with `resource`. Up to 20                |
| `clientIdMetadata`      | off             | `{ scopes, allowedHosts }` takes metadata documents as client ids          |
| `dynamicRegistration`   | off             | `{ scopes, allow }` turns on `POST /oidc/register`                         |
| `maximumClients`        | `100`           | Most clients of each kind, from 1 to 10000                                 |
| `appSchemes`            | `[]`            | App schemes without a dot for redirect URIs, such as `cursor`              |
| `authorize`             | everyone        | Who may use which app                                                      |
| `getIdTokenClaims`      | none            | Extra ID token claims                                                      |
| `getUserinfoClaims`     | none            | Extra userinfo claims                                                      |
| `getAccessTokenClaims`  | none            | Extra access token claims                                                  |
| `claimsSupported`       | `[]`            | Your claim names, for discovery                                            |
| `internalHosts`         | `[]`            | Hosts on your network that back-channel logout may call                    |
| `resolveHost`           | system DNS      | Looks up a host before it is called. `null` skips the check                |

## Rate limits

Each limit counts one IP address for a minute. Servers sign in all their users from one address,
so the routes they call have high limits.

| Route                                                        | Requests a minute |
| ------------------------------------------------------------ | ----------------- |
| `/oidc/token`, `/oidc/par`, `/oidc/userinfo`, `/oidc/revoke` | 600               |
| `/oidc/introspect`                                           | 3000              |
| `/oidc/authorize`                                            | 60                |
| `/oidc/logout`                                               | 30                |
| `/oidc/consent`, `/oidc/logout/confirm`                      | 20                |
| `/oidc/consents/revoke`                                      | 10                |
| `/oidc/register`                                             | 5                 |

Change one with `rateLimit: { customRules: { '/oidc/token': { window: 60, max: 5000 } } }`. OAuth
routes answer 429 with `error: temporarily_unavailable` and `Retry-After`.

## APIs and MCP servers

List the APIs your users can grant access to in `resources`. An app names one with the
`resource` parameter on `/oidc/authorize` (and may repeat it on `/oidc/token`). The access token
then carries that API alone in `aud`, so a token meant for one API is refused by every other one.
`https://api.example.com` and `https://api.example.com/` count as the same API; the token has the
form you listed. A refresh keeps the same API, and an API you take off the list gets no new
tokens. See [Agent and MCP sign-in](mcp.md) to protect the API itself.

## Security

- PKCE with `S256` is required for every client. `plain`, the implicit flow and request objects
  are refused.
- A wrong client or redirect URI shows an error and never redirects, so the flow can not be used
  as an open redirect.
- Every redirect carries `iss`, so a client can tell which provider answered
  ([RFC 9207](https://www.rfc-editor.org/rfc/rfc9207)).
- Codes last 60 seconds and work once. A second use ends the sign-in: its refresh token stops, and
  its access token fails at userinfo and introspection.
- Consent requests belong to the user who started them. An impersonated session can never give
  consent.
- Secrets are compared in constant time, and an unknown client takes as long as a known one.
- Token responses are never cached (`Cache-Control: no-store`).
- Events such as `oidc.refresh-token-reused` and `oidc.client-auth-failed` reach your event
  handlers.
- Serve your consent page with `Content-Security-Policy: frame-ancestors 'none'` so no other site
  can frame it.

Run `auth.api.purgeExpired()` on a schedule: it deletes sign-ins, codes and requests that ended.

## Not supported

Signed request objects (`request`), the `claims` parameter, encrypted tokens, pairwise subject ids,
mutual TLS, front-channel logout, `response_mode` other than `query`, and DPoP server nonces. The
OpenID Foundation's conformance suite has not been run against this provider.

## Related pages

- [Agent and MCP sign-in](mcp.md), to let AI agents in and protect the API they call.
- [Machine-to-machine access](client-credentials.md), for services with no user.
- [JWT and JWKS](jwt.md), for signing keys and their rotation.
