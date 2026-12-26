# Set up SSO and SCIM for each identity provider

These guides are for your customer's IT team. Each one says what to create in their identity
provider, which values to copy into your app, and how to check it works. Send the right page to
the customer, or copy its steps into your own help center.

Identity providers rename their screens often. The values in each guide are what matter: if a
menu has moved, look for the field by name.

They assume your app already has the [`sso`](../../api/sso.md) plugin, and
[`saml`](../../api/saml.md) or [`scim`](../../api/scim.md) for those parts. Steps for IT say what to
click. Code samples and settings such as `groupsClaim` and `roleMapping` are for you, the developer.

| Identity provider                       | Sign-in (OpenID Connect) | Sign-in (SAML) | Provisioning (SCIM) | Roles from groups           |
| --------------------------------------- | ------------------------ | -------------- | ------------------- | --------------------------- |
| [Okta](okta.md)                         | Yes                      | Yes            | Yes                 | Group names                 |
| [Microsoft Entra ID](entra-id.md)       | Yes                      | Yes            | Yes                 | Group IDs, or app roles     |
| [Google Workspace](google-workspace.md) | Yes                      | Yes            | No                  | With SAML only              |
| [OneLogin](onelogin.md)                 | Yes                      | Yes            | Yes, separate app   | Group names                 |
| [JumpCloud](jumpcloud.md)               | Yes                      | Yes            | Yes                 | Group names                 |
| [Keycloak](keycloak.md)                 | Yes                      | Yes            | No built-in SCIM    | Group names                 |
| [Auth0](auth0.md)                       | Yes                      | Yes            | No built-in SCIM    | Group names, from an Action |

The SAML steps are written out for Okta, Entra ID and Google Workspace. The other providers take
the same two values, the ACS URL and the entity ID, in their SAML app settings. See
[SAML single sign-on](../../api/saml.md).

## What you give the customer

Before IT starts, give them these values. The `providerId` is the one you choose when you create
their connection, such as `acme`.

| Value                | Example                                               |
| -------------------- | ----------------------------------------------------- |
| Sign-in redirect URI | `https://your-app.com/api/auth/sso/callback/acme`     |
| Sign-in start URL    | `https://your-app.com/sign-in` (your own page)        |
| SAML ACS URL         | `https://your-app.com/api/auth/saml/acs/acme`         |
| SAML entity ID       | `https://your-app.com/api/auth/saml/metadata/acme`    |
| SCIM base URL        | `https://your-app.com/api/auth/scim/v2`               |
| SCIM bearer token    | The `scim_…` token from `createScimToken`, shown once |
| DNS TXT record       | The `record` from `createSsoDomain`                   |

## What the customer gives you

| Value         | Where it goes                                                            |
| ------------- | ------------------------------------------------------------------------ |
| Issuer URL    | `issuer` in `createSsoConnection`                                        |
| Client ID     | `clientId`                                                               |
| Client secret | `clientSecret`. Ask for it over a secure channel, never by email or chat |
| Groups claim  | `groupsClaim`, if they want roles from groups                            |
| Group names   | `roleMapping` keys, or `groupRoles` for SCIM                             |

## The order that works

1. Claim and verify the customer's email domain. Nothing signs in until the TXT record checks out.
2. Create the connection with their issuer, client ID and secret.
3. Have one test user sign in. Check they land in the right organization with the right role.
4. Turn on SCIM, if their provider supports it, and push a test user and a test group. Your auth
   route must accept PUT, PATCH and DELETE, or [removing people fails](../../api/scim.md#mounting).
5. Deactivate the test user in their provider. Check their session ends and they can't sign in.

Step 5 is the one customers skip and the one their security team asks about. Run it every time.

## When a sign-in fails

Errors come back to your `errorCallbackURL` as `?error=` with a lower-case code.

| Code                     | Usual cause                                                              |
| ------------------------ | ------------------------------------------------------------------------ |
| `sso_email_not_allowed`  | The email is on a domain the organization hasn't verified, or is missing |
| `sso_email_not_verified` | The provider sent `email_verified: false`                                |
| `sso_not_found`          | The redirect URI's `providerId` matches no connection, or it is off      |
| `signup_disabled`        | The user has no account, and `disableSignUp` is on                       |
| `state_mismatch`         | The sign-in took too long, or finished in another browser                |
| `invalid_id_token`       | Wrong issuer or client ID, or the token's signature didn't check out     |
| `access_denied`          | The user isn't assigned to the app in the identity provider              |

When the email is missing, add the `email` claim to the ID token. [Error
codes](../../reference/errors.md) explains every code, the `saml_…` ones included.

A user that SCIM deactivated is refused with `SIGN_IN_BLOCKED`, whichever way they sign in.
