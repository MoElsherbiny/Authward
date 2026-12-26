# Error codes

Every error is an `AuthwardError` with a stable `code`, an HTTP `status` and a safe
`message`. The HTTP body is `{ code, message, issues? }`. OAuth callbacks redirect with
`?error=<code in lower case>` instead, and the built-in error page at `/error` links here.

In your own code, decide by `code`, never by `message`, which can change:

```ts
// In the browser. Client calls answer with `error` and don't throw.
const { error } = await authClient.signIn.email({ email, password })
if (error?.code === 'EMAIL_NOT_VERIFIED') showVerifyHint()
```

```ts
import { AuthwardError } from '@authward/core'

// On the server, `auth.api` throws.
try {
  await auth.api.signInEmail({ body: { email, password } })
} catch (error) {
  if (error instanceof AuthwardError && error.code === 'EMAIL_NOT_VERIFIED') showVerifyHint()
  else throw error
}
```

Codes from plugins and other packages are marked with the plugin's name. The
[error code index](error-index.md) lists every code with its package.

<a id="invalid-options"></a>

## INVALID_OPTIONS

Status 500. Message: "Authward options are invalid."

A `createAuth` option is wrong. The message names the option. Fix it and restart.

<a id="validation-error"></a>

## VALIDATION_ERROR

Status 400. Message: "The request input is invalid."

The request body or query failed validation. `issues` lists each field.

<a id="bad-request"></a>

## BAD_REQUEST

Status 400. Message: "The request could not be processed."

The request could not be read, for example broken JSON.

<a id="unauthorized"></a>

## UNAUTHORIZED

Status 401. Message: "You need to sign in."

No valid session. Sign in again.

<a id="forbidden"></a>

## FORBIDDEN

Status 403. Message: "You do not have access to this."

Signed in, but not allowed to do this, or a hook stopped it.

<a id="invalid-origin"></a>

## INVALID_ORIGIN

Status 403. Message: "This request came from a site that is not trusted."

The `Origin` header is not your app or a `trustedOrigins` entry. Add the origin, or call from your own site.

<a id="not-found"></a>

## NOT_FOUND

Status 404. Message: "Not found."

No route at this path.

<a id="method-not-allowed"></a>

## METHOD_NOT_ALLOWED

Status 405. Message: "This method is not allowed here."

The route exists with another method. The `Allow` header lists it.

<a id="conflict"></a>

## CONFLICT

Status 409. Message: "This conflicts with existing data."

A unique value already exists.

<a id="payload-too-large"></a>

## PAYLOAD_TOO_LARGE

Status 413. Message: "The request body is too large."

The body is over `advanced.maxBodySize`.

<a id="unsupported-media-type"></a>

## UNSUPPORTED_MEDIA_TYPE

Status 415. Message: "Send JSON or a URL-encoded form."

Send `application/json` or a URL-encoded form.

<a id="too-many-requests"></a>

## TOO_MANY_REQUESTS

Status 429. Message: "Too many requests. Try again later."

Rate limited. Wait for the `Retry-After` seconds.

<a id="internal-error"></a>

## INTERNAL_ERROR

Status 500. Message: "Something went wrong."

Something failed on the server. The detail is in your logs, never in the answer.

<a id="invalid-email-or-password"></a>

## INVALID_EMAIL_OR_PASSWORD

Status 401. Message: "The email or password is wrong."

Wrong email or password. The same answer for both, so emails cannot be probed.

<a id="invalid-password"></a>

## INVALID_PASSWORD

Status 400. Message: "The password is wrong."

The current password is wrong, for example on change password.

<a id="user-already-exists"></a>

## USER_ALREADY_EXISTS

Status 422. Message: "An account with this email already exists."

Sign-up with an email that has an account. Offer sign-in or a reset.

<a id="email-not-verified"></a>

## EMAIL_NOT_VERIFIED

Status 403. Message: "Verify your email address first."

`requireEmailVerification` is on and the email is not verified yet. A new link was sent.

<a id="invalid-token"></a>

## INVALID_TOKEN

Status 400. Message: "This link is invalid or has expired."

An email link is wrong, used or expired. Ask for a new one.

<a id="password-too-weak"></a>

## PASSWORD_TOO_WEAK

Status 400. Message: "Choose a stronger password."

The password is too short or too weak for your `password` settings.

<a id="password-reused"></a>

## PASSWORD_REUSED

Status 400. Message: "Choose a password you have not used before."

The new password matches a recent one.

<a id="password-already-set"></a>

## PASSWORD_ALREADY_SET

Status 409. Message: "This account already has a password. Change it instead."

`/set-password` is only for accounts without a password. Use `/change-password`.

<a id="password-leaked"></a>

## PASSWORD_LEAKED

Status 400. Message: "This password has appeared in a data breach. Choose another."

The password is in a known breach list. Choose another.

<a id="session-not-fresh"></a>

## SESSION_NOT_FRESH

Status 403. Message: "Confirm your password or sign in again to do this."

A sensitive action needs a session that started within `session.freshAge` (10 minutes by default).
Send the current password with the request or to `POST /confirm-password`, or sign in again.

<a id="invalid-callback-url"></a>

## INVALID_CALLBACK_URL

Status 400. Message: "The callback URL is not allowed."

A `callbackURL` is not on your app or a `trustedOrigins` entry. Use a relative path or add the origin.

<a id="feature-disabled"></a>

## FEATURE_DISABLED

Status 404. Message: "This feature is not turned on."

The feature is off in your options, such as `accountLinking.enabled: false`.

<a id="sign-in-blocked"></a>

## SIGN_IN_BLOCKED

Status 403. Message: "This sign-in was stopped for your safety. Try again later or contact support."

A sign-in check, such as risk checks, blocked this sign-in.

<a id="challenge-required"></a>

## CHALLENGE_REQUIRED

Status 401. Message: "Start the sign-in again to get a new code."

The sign-in challenge is missing or expired. Start the sign-in again.

<a id="challenge-locked"></a>

## CHALLENGE_LOCKED

Status 403. Message: "Too many wrong codes. Start the sign-in again."

Five wrong codes. Start the sign-in again.

<a id="provider-not-found"></a>

## PROVIDER_NOT_FOUND

Status 404. Message: "This sign-in provider is not set up."

No provider with this id. Check `socialProviders` and the `provider` you sent.

<a id="state-mismatch"></a>

## STATE_MISMATCH

Status 400. Message: "The sign-in expired or was started in another browser. Try again."

The OAuth state is unknown, used, expired (10 minutes) or from another browser. Start the sign-in again from the same browser.

<a id="no-code"></a>

## NO_CODE

Status 400. Message: "The provider did not send a sign-in code. Try again."

The provider came back without a `code`. Start the sign-in again.

<a id="access-denied"></a>

## ACCESS_DENIED

Status 403. Message: "The sign-in was cancelled at the provider."

The user cancelled at the provider.

<a id="provider-error"></a>

## PROVIDER_ERROR

Status 502. Message: "The provider answered with an error."

The provider sent an error back, or its discovery document is wrong.

<a id="token-exchange-failed"></a>

## TOKEN_EXCHANGE_FAILED

Status 502. Message: "The provider did not accept the sign-in. Try again."

The provider refused the code: a wrong client secret or redirect URI, or a code used twice.

<a id="invalid-id-token"></a>

## INVALID_ID_TOKEN

Status 401. Message: "The provider sent an ID token that could not be verified."

The ID token's signature, issuer, audience, expiry or nonce did not match.

<a id="user-info-failed"></a>

## USER_INFO_FAILED

Status 502. Message: "The provider did not send your profile. Try again."

The provider's profile could not be read, or it had no user id.

<a id="email-not-found"></a>

## EMAIL_NOT_FOUND

Status 400. Message: "The provider did not share an email address."

The provider shared no email. Ask for the email scope, or make the email public at the provider.

<a id="account-not-linked"></a>

## ACCOUNT_NOT_LINKED

Status 409. Message: "An account with this email exists. Sign in to it, then link this provider."

A user with this email exists, and this provider may not join it on its own. Sign in, then link the provider, or add it to `accountLinking.trustedProviders`.

<a id="signup-disabled"></a>

## SIGNUP_DISABLED

Status 403. Message: "New accounts cannot be made with this provider."

`disableSignUp` is on for this provider and no user matches.

<a id="account-already-linked"></a>

## ACCOUNT_ALREADY_LINKED

Status 409. Message: "This provider account is linked to another user."

This provider account belongs to another user.

<a id="last-account"></a>

## LAST_ACCOUNT

Status 400. Message: "Add another way to sign in before removing this one."

Unlinking would leave no way to sign in.

<a id="email-does-not-match"></a>

## EMAIL_DOES_NOT_MATCH

Status 400. Message: "Link a provider account with the same email as yours."

The provider email differs from the user's. Turn on `accountLinking.allowDifferentEmails` to allow it.

<a id="account-not-found"></a>

## ACCOUNT_NOT_FOUND

Status 404. Message: "No linked account was found."

The user has no linked account for this provider.

<a id="token-refresh-failed"></a>

## TOKEN_REFRESH_FAILED

Status 502. Message: "The provider did not refresh the access token. Sign in again."

No refresh token, or the provider refused it. Sign in with the provider again.

<a id="access-token-not-found"></a>

## ACCESS_TOKEN_NOT_FOUND

Status 404. Message: "No access token is stored for this account. Link it again."

The account is linked, but holds neither an access token nor a refresh token, for example because
the user only ever signed in with an ID token. Send them through `linkSocial` to get one.

<a id="invalid-two-factor-code"></a>

## INVALID_TWO_FACTOR_CODE (plugins)

Status 401. Message: "The code is wrong or has expired."

The two-factor code is wrong or expired.

<a id="two-factor-not-enabled"></a>

## TWO_FACTOR_NOT_ENABLED (plugins)

Status 400. Message: "Two-factor sign-in is not set up for this account."

The user has not set up two-factor sign-in.

<a id="invalid-otp"></a>

## INVALID_OTP (plugins)

Status 400. Message: "The code is wrong or has expired."

An email or text code is wrong, used or expired. Ask for a new one.

<a id="too-many-attempts"></a>

## TOO_MANY_ATTEMPTS (plugins)

Status 429. Message: "Too many wrong codes. Ask for a new one."

The code took `allowedAttempts` wrong tries and was deleted.

<a id="invalid-phone-number"></a>

## INVALID_PHONE_NUMBER (plugins)

Status 400. Message: "Enter the phone number in international format, such as +14155550123."

The number is not in E.164 form, or `validatePhoneNumber` refused it.

<a id="phone-number-not-allowed"></a>

## PHONE_NUMBER_NOT_ALLOWED (plugins)

Status 403. Message: "Codes cannot be sent to this country."

The number's country is not in `allowedCountries`. `+1` covers the US and Canada only, so list other
places that share it by their own code, such as `JM`.

<a id="captcha-required"></a>

## CAPTCHA_REQUIRED (plugins)

Status 400. Message: "Complete the captcha and try again."

The route needs a captcha and the `x-captcha-response` header was missing.

<a id="captcha-failed"></a>

## CAPTCHA_FAILED (plugins)

Status 403. Message: "The captcha check failed. Try again."

The captcha service refused the token, or the reCAPTCHA score was below `minScore`.

<a id="anonymous-not-allowed"></a>

## ANONYMOUS_NOT_ALLOWED (plugins)

Status 400. Message: "Anonymous users cannot do this. Create an account first."

A guest tried to change how the account signs in, create an API key, or call a path in
`blockedPaths`. They can sign up, or verify a phone number, link a provider or add a passkey.

<a id="too-many-codes"></a>

## TOO_MANY_CODES (plugins)

Status 429. Message: "Too many codes were sent. Try again later."

The number, the user or the whole app reached an hourly limit of the phoneNumber plugin, or the user
asked for more than ten emailed two-factor codes in an hour.

<a id="phone-number-in-use"></a>

## PHONE_NUMBER_IN_USE (plugins)

Status 409. Message: "This phone number belongs to another account."

Another user already verified this number.

<a id="invalid-username"></a>

## INVALID_USERNAME (plugins)

Status 400. Message: "Choose another username."

The name is too short or long, has characters that are not allowed, or is reserved.
`isUsernameAvailable` says which.

<a id="username-taken"></a>

## USERNAME_TAKEN (plugins)

Status 409. Message: "This username is taken."

Another user has the name, or gave it up less than `releaseAfterDays` ago.

<a id="invalid-username-or-password"></a>

## INVALID_USERNAME_OR_PASSWORD (plugins)

Status 401. Message: "The username or password is wrong."

The answer is the same whether or not the name exists.

<a id="invalid-phone-number-or-password"></a>

## INVALID_PHONE_NUMBER_OR_PASSWORD (plugins)

Status 401. Message: "The phone number or password is wrong."

Phone sign-in failed. The message never says which part was wrong.

<a id="step-up-required"></a>

## STEP_UP_REQUIRED (plugins)

Status 403. Message: "Confirm it is you with your second factor first."

A sensitive change needs a fresh second-factor proof. Call `twoFactor.stepUp` or `signInWithPasskey({ use: 'step-up' })`, then retry.

<a id="passkey-not-found"></a>

## PASSKEY_NOT_FOUND (passkey)

Status 404. Message: "This passkey is not registered."

The passkey was deleted or belongs to another site.

<a id="passkey-verification-failed"></a>

## PASSKEY_VERIFICATION_FAILED (passkey)

Status 400. Message: "The passkey could not be verified."

The signature, origin, counter or challenge did not match.

<a id="passkey-challenge-expired"></a>

## PASSKEY_CHALLENGE_EXPIRED (passkey)

Status 400. Message: "The passkey prompt expired. Try again."

The challenge is older than `challengeExpiresIn`, or was used already.

<a id="too-many-passkeys"></a>

## TOO_MANY_PASSKEYS (passkey)

Status 400. Message: "Remove a passkey before adding another."

The user has `maxPasskeys` passkeys.

<a id="passkey-not-allowed"></a>

## PASSKEY_NOT_ALLOWED (passkey)

Status 403. Message: "This kind of passkey is not accepted here."

The authenticator is not in `allowedAaguids`, did not prove its model, or `verifyAttestation` refused it.

<a id="organization-not-found"></a>

## ORGANIZATION_NOT_FOUND (organization)

Status 404. Message: "The organization was not found."

No organization has that id or slug, or the caller is not a member. Both answer the same way so ids of other tenants reveal nothing.

<a id="permission-denied"></a>

## PERMISSION_DENIED (organization)

Status 403. Message: "Your role does not allow this."

The member's roles don't grant the permission the route needs, or the route needs an owner.

<a id="slug-taken"></a>

## SLUG_TAKEN (organization)

Status 409. Message: "This slug is taken. Choose another."

Another organization uses the slug.

<a id="organization-limit-reached"></a>

## ORGANIZATION_LIMIT_REACHED (organization)

Status 400. Message: "You have reached the most organizations you can create."

The user has created `organizationLimit` organizations.

<a id="membership-limit-reached"></a>

## MEMBERSHIP_LIMIT_REACHED (organization)

Status 400. Message: "This organization has reached its member limit."

Members plus pending invitations reached `membershipLimit`.

<a id="invitation-limit-reached"></a>

## INVITATION_LIMIT_REACHED (organization)

Status 400. Message: "This organization has too many pending invitations."

Pending invitations reached `invitationLimit`.

<a id="team-limit-reached"></a>

## TEAM_LIMIT_REACHED (organization)

Status 400. Message: "This organization has the most teams it can have."

The organization has `teams.maxTeams` teams.

<a id="invitation-not-found"></a>

## INVITATION_NOT_FOUND (organization)

Status 404. Message: "The invitation was not found or has expired."

The invitation doesn't exist, has expired, was used, or was sent to another email.

<a id="already-member"></a>

## ALREADY_MEMBER (organization)

Status 409. Message: "This person is already a member."

The person is already in the organization.

<a id="last-owner"></a>

## LAST_OWNER (organization)

Status 400. Message: "An organization needs at least one owner."

The change would leave the organization with no owner.

<a id="role-not-found"></a>

## ROLE_NOT_FOUND (organization)

Status 400. Message: "This role does not exist."

The role name isn't a built-in or custom role of this organization.

<a id="team-not-found"></a>

## TEAM_NOT_FOUND (organization)

Status 404. Message: "The team was not found."

No team has that id, or the caller can't see it.

<a id="member-not-found"></a>

## MEMBER_NOT_FOUND (organization)

Status 404. Message: "The member was not found."

No member of this organization matches the id or email.

<a id="organization-sso-required"></a>

## ORGANIZATION_SSO_REQUIRED (organization)

Status 403. Message: "Sign in with your company account to open this organization."

The organization has `requireSso` on and this session did not come from its identity provider. Sign in through SSO again.

<a id="organization-two-factor-required"></a>

## ORGANIZATION_TWO_FACTOR_REQUIRED (organization)

Status 403. Message: "This organization requires two-factor sign-in. Turn it on first."

The organization's `requireTwoFactor` setting is on and the user has no two-factor sign-in.

<a id="organization-ip-not-allowed"></a>

## ORGANIZATION_IP_NOT_ALLOWED (organization)

Status 403. Message: "This organization cannot be opened from your network."

The client IP is outside the organization's `ipAllowList`, or no IP could be read.

<a id="organization-session-too-old"></a>

## ORGANIZATION_SESSION_TOO_OLD (organization)

Status 403. Message: "Sign in again to open this organization."

The session is older than the organization's `maxSessionAge`.

<a id="already-invited"></a>

## ALREADY_INVITED (organization)

Status 409. Message: "This person already has a pending invitation. Resend it instead."

A pending invitation exists for that email. Pass `resend: true` to send it again.

<a id="role-in-use"></a>

## ROLE_IN_USE (organization)

Status 400. Message: "Members still hold this role, or an invitation offers it. Change those first."

A member still holds the custom role being deleted, or a pending invitation offers it.

<a id="role-name-taken"></a>

## ROLE_NAME_TAKEN (organization)

Status 409. Message: "A role with this name already exists."

The name is a built-in role or another custom role.

<a id="admin-permission-denied"></a>

## ADMIN_PERMISSION_DENIED (admin)

Status 403. Message: "You do not have permission to do this."

The caller's admin role does not grant this permission, the target user's roles grant more
than the caller's, or the role being given is above the caller's own. Anything a role does
not grant is refused.

<a id="admin-role-not-found"></a>

## ADMIN_ROLE_NOT_FOUND (admin)

Status 400. Message: "This role does not exist."

The role is empty or names a role that is not in the plugin's `roles` option.

<a id="admin-session-not-found"></a>

## ADMIN_SESSION_NOT_FOUND (admin)

Status 404. Message: "This user has no session with this id."

The session id does not belong to that user, or the session has already ended.

<a id="admin-user-not-found"></a>

## ADMIN_USER_NOT_FOUND (admin)

Status 404. Message: "No user has this id."

No user has that id.

<a id="cannot-act-on-self"></a>

## CANNOT_ACT_ON_SELF (admin)

Status 400. Message: "You cannot do this to your own account."

An admin tried an action that is never allowed on their own account, such as banning,
deleting or impersonating it.

<a id="cannot-impersonate-admin"></a>

## CANNOT_IMPERSONATE_ADMIN (admin)

Status 403. Message: "Admins cannot be impersonated."

The target user holds an admin role, and `allowImpersonatingAdmins` is off.

<a id="impersonation-forbidden"></a>

## IMPERSONATION_FORBIDDEN (admin)

Status 403. Message: "This is not allowed while you are signed in as another user."

While an admin is signed in as another user, changes are refused. Sign-out and stopping the impersonation still work.

<a id="not-impersonating"></a>

## NOT_IMPERSONATING (admin)

Status 400. Message: "You are not signed in as another user."

Stop impersonating was called from a session that is not an impersonation.

<a id="api-key-expired"></a>

## API_KEY_EXPIRED (api-key)

Status 400. Message: "This key has expired. Create a new key instead."

An expired API key cannot be rotated into a fresh secret. Create a new key instead.

<a id="api-key-expiry-not-allowed"></a>

## API_KEY_EXPIRY_NOT_ALLOWED (api-key)

Status 400. Message: "Choose when the key expires, within the allowed time."

The key was asked to never expire while `allowNoExpiry` is off, or `expiresIn` is longer than `maxExpiresIn`.

<a id="api-key-limit-reached"></a>

## API_KEY_LIMIT_REACHED (api-key)

Status 400. Message: "You have too many API keys. Delete one first."

The user already holds `maxKeysPerUser` keys. Delete one first.

<a id="api-key-locked"></a>

## API_KEY_LOCKED (api-key)

Status 403. Message: "An administrator turned this key off. Ask them, or make a new key."

An operator or the company directory turned the key off. Only `auth.api.manageApiKey` can turn it on again.

<a id="api-key-not-found"></a>

## API_KEY_NOT_FOUND (api-key)

Status 404. Message: "No API key of yours has this id."

No key with that id belongs to the caller. Other users' keys answer the same way, so ids reveal nothing.

<a id="api-key-permission-not-grantable"></a>

## API_KEY_PERMISSION_NOT_GRANTABLE (api-key)

Status 403. Message: "You cannot give a key this permission."

The key asked for a permission outside `grantablePermissions`.

<a id="api-key-turned-off"></a>

## API_KEY_TURNED_OFF (api-key)

Status 400. Message: "This key is turned off. Turn it on before you rotate it."

Rotating a disabled key would give a secret that never works.

<a id="consent-required"></a>

## CONSENT_REQUIRED (privacy)

Status 400. Message: "Sign-up needs agreement to: …."

Sign-up left out a purpose that is marked required. The message lists the missing purposes.

<a id="unknown-consent"></a>

## UNKNOWN_CONSENT (privacy)

Status 400. Message: ""…" is not something users can agree to here."

The request named a consent purpose that is not in the plugin's `consents` option.

<a id="user-not-found"></a>

## USER_NOT_FOUND (privacy)

Status 404. Message: "No such user."

A server-side export or erase named a user id that does not exist.

<a id="session-not-found"></a>

## SESSION_NOT_FOUND (multi-session)

Status 404. Message: "This browser holds no session with this id."

The browser holds no session with that id. A session of another account answers the same way, so one account cannot reach another's sessions.

<a id="expo-invalid-callback"></a>

## EXPO_INVALID_CALLBACK (expo)

Status 400. Message: "The app link is not one of the allowed schemes or trusted origins."

The app link the sign-in should return to is not one of the allowed app schemes or trusted origins.

<a id="expo-invalid-challenge"></a>

## EXPO_INVALID_CHALLENGE (expo)

Status 400. Message: "The PKCE challenge must be 43 base64url characters."

The PKCE code challenge is not 43 base64url characters. The Expo client makes a valid one, so this means a hand-made request.

<a id="expo-invalid-flow"></a>

## EXPO_INVALID_FLOW (expo)

Status 400. Message: "This sign-in is unknown or took too long. Start it again in the app."

The browser opened an app sign-in that was changed, finished or started over ten minutes ago. Start it again in the app.

<a id="expo-invalid-code"></a>

## EXPO_INVALID_CODE (expo)

Status 400. Message: "This sign-in code is unknown, used, expired or for another app."

The one-time sign-in code is unknown, already used, expired, or was made for a different code verifier. Start the sign-in again.

<a id="saml-choose-connection"></a>

## SAML_CHOOSE_CONNECTION (saml)

Status 400. Message: "This organization has more than one SAML connection. Pass providerId."

The organization has more than one SAML connection. Pass `providerId` as well.

<a id="saml-email-not-allowed"></a>

## SAML_EMAIL_NOT_ALLOWED (saml)

Status 403. Message: "Your email is not on one of this organization's verified domains."

The email in the assertion is not on one of the organization's verified domains, so it is refused even though the identity provider vouches for it.

<a id="saml-idp-initiated-disabled"></a>

## SAML_IDP_INITIATED_DISABLED (saml)

Status 400. Message: "Start the sign-in from this app, not from the identity provider."

The identity provider started the sign-in, and IdP-initiated sign-in is off for this connection. Start it from the app instead.

<a id="saml-invalid-certificate"></a>

## SAML_INVALID_CERTIFICATE (saml)

Status 400. Message: "A certificate is not a valid PEM X.509 certificate."

A certificate could not be read as a PEM X.509 certificate.

<a id="saml-invalid-metadata"></a>

## SAML_INVALID_METADATA (saml)

Status 400. Message: "The metadata could not be read, or it lists no SSO URL or certificate."

The metadata XML could not be read, is unsafe, or lists no SSO URL or signing certificate.

<a id="saml-invalid-response"></a>

## SAML_INVALID_RESPONSE (saml)

Status 400. Message: "The sign-in response from your identity provider was not accepted."

The SAML response failed a check, such as its signature, audience, destination, times or replay. The user sees a general message and the server log says which check failed.

<a id="saml-invalid-role"></a>

## SAML_INVALID_ROLE (saml)

Status 400. Message: "A role mapping can only give the roles listed in assignableRoles."

A role mapping gives a role that is not in `assignableRoles`.

<a id="saml-limit-reached"></a>

## SAML_LIMIT_REACHED (saml)

Status 400. Message: "This organization has reached its limit of SAML connections."

The organization already has `maximumConnections` SAML connections.

<a id="saml-invalid-logout"></a>

## SAML_INVALID_LOGOUT (saml)

Status 400. Message: "The sign-out message from your identity provider was not accepted."

A single logout message failed a check: its signature, sender, address, age, or it was used before. The server log says which.

<a id="saml-not-found"></a>

## SAML_NOT_FOUND (saml)

Status 404. Message: "No SAML sign-in is set up for this."

No SAML connection matches, or it is turned off.

<a id="saml-no-subject"></a>

## SAML_NO_SUBJECT (saml)

Status 400. Message: "The identity provider sent no stable user id."

The assertion had no stable user id (NameID), so the user cannot be matched safely.

<a id="saml-provider-taken"></a>

## SAML_PROVIDER_TAKEN (saml)

Status 409. Message: "A connection with this id already exists."

Another connection already uses that `providerId`.

<a id="saml-request-mismatch"></a>

## SAML_REQUEST_MISMATCH (saml)

Status 400. Message: "This sign-in was started in another browser or has expired. Try again."

The response answers a request made in another browser, or the request expired. Start the sign-in again.

<a id="saml-signing-key-required"></a>

## SAML_SIGNING_KEY_REQUIRED (saml)

Status 400. Message: "This identity provider wants signed requests. Set the saml plugin's signingKeys first."

The connection has `signRequests` on, or its metadata asks for signed requests, and the plugin has no `signingKeys`.

<a id="scim-limit-reached"></a>

## SCIM_LIMIT_REACHED (scim)

Status 400. Message: "This organization has reached its token limit. Delete an old token first."

The organization already has `maximumTokens` SCIM tokens. Delete an old one first.

<a id="scim-organization-not-found"></a>

## SCIM_ORGANIZATION_NOT_FOUND (scim)

Status 404. Message: "No such organization."

No organization has that id.

<a id="scim-token-not-found"></a>

## SCIM_TOKEN_NOT_FOUND (scim)

Status 404. Message: "No such SCIM token."

No SCIM token has that id in this organization.

<a id="sso-choose-connection"></a>

## SSO_CHOOSE_CONNECTION (sso)

Status 400. Message: "This organization has more than one connection. Pass providerId."

The organization has more than one OpenID Connect connection. Pass `providerId` as well.

<a id="sso-domain-not-verified"></a>

## SSO_DOMAIN_NOT_VERIFIED (sso)

Status 400. Message: "The DNS record was not found. DNS changes can take a while to show."

The TXT record for the domain was not found. DNS changes can take a while to show, so try again later.

<a id="sso-domain-taken"></a>

## SSO_DOMAIN_TAKEN (sso)

Status 409. Message: "Another organization has already verified this domain."

Another organization has already verified this email domain.

<a id="sso-email-not-allowed"></a>

## SSO_EMAIL_NOT_ALLOWED (sso)

Status 403. Message: "Your email is not on one of this organization's verified domains."

The email is not on one of the organization's verified domains, so it is refused even though the provider vouches for it.

<a id="sso-email-not-verified"></a>

## SSO_EMAIL_NOT_VERIFIED (sso)

Status 403. Message: "Your identity provider says your email is not verified. Ask your IT team."

The `email_verified` claim is false. Set `trustUnverifiedEmail` on the connection only when the provider always sends false and nobody can register there themselves.

<a id="sso-invalid-role"></a>

## SSO_INVALID_ROLE (sso)

Status 400. Message: "A role mapping can only give the roles listed in assignableRoles."

A role mapping gives a role that is not in `assignableRoles`.

<a id="sso-issuer-invalid"></a>

## SSO_ISSUER_INVALID (sso)

Status 400. Message: "The issuer's OpenID configuration could not be read, or it lists no keys."

The issuer's OpenID configuration could not be fetched or read, or it lists no signing keys.

<a id="sso-limit-reached"></a>

## SSO_LIMIT_REACHED (sso)

Status 400. Message: "This organization has reached its limit."

The organization already has `maximumConnections` connections or `maximumDomains` domains.

<a id="sso-not-found"></a>

## SSO_NOT_FOUND (sso)

Status 404. Message: "No single sign-on is set up for this."

No connection or domain matches, or it belongs to another organization.

<a id="sso-provider-taken"></a>

## SSO_PROVIDER_TAKEN (sso)

Status 409. Message: "A connection with this id already exists."

Another connection already uses that `providerId`.

<a id="sso-required"></a>

## SSO_REQUIRED (sso)

Status 403. Message: "Your company requires single sign-on. Sign in with your company account."

The email is on a domain whose organization has `requireSso` on, so passwords, links, codes, social sign-in, passkeys and sign-up are refused. Send the user to `/sign-in/sso` or `/sign-in/saml`. Owners of the organization are let through.

<a id="sso-setup-changed"></a>

## SSO_SETUP_CHANGED (sso-setup)

Status 409. Message: "The setup changed after it was reviewed. Review it again before approving."

A connection, domain or SCIM token on this setup link changed after it was finished or reviewed. Review the current setup again before approving.

<a id="sso-setup-forbidden"></a>

## SSO_SETUP_FORBIDDEN (sso-setup)

Status 403. Message: "Only an organization admin can manage setup links."

The caller is a member but not an admin of the organization.

<a id="sso-setup-issuer-not-allowed"></a>

## SSO_SETUP_ISSUER_NOT_ALLOWED (sso-setup)

Status 400. Message: "Use the https address of a public identity provider."

The issuer is not an https address, points at a private network, or is not allowed by the plugin's options.

<a id="sso-setup-limit-reached"></a>

## SSO_SETUP_LIMIT_REACHED (sso-setup)

Status 400. Message: "This organization already has 3 working setup links. Stop one first."

The organization already has 3 setup links that still work. Stop one first.

<a id="sso-setup-not-finished"></a>

## SSO_SETUP_NOT_FINISHED (sso-setup)

Status 409. Message: "This link still works, so the setup could change after you review it. Ask IT to press Finish."

A setup link can be approved only once it is finished or expired, so nobody who holds it can swap what was reviewed.

<a id="sso-setup-not-found"></a>

## SSO_SETUP_NOT_FOUND (sso-setup)

Status 404. Message: "Not found."

The link or connection is not the one this setup link was made for.

<a id="sso-setup-unauthorized"></a>

## SSO_SETUP_UNAUTHORIZED (sso-setup)

Status 401. Message: "This setup link is not valid. Ask your administrator for a new one."

The setup link is missing, wrong, expired or was stopped. Ask an admin for a new one.

<a id="stripe-event-in-progress"></a>

## STRIPE_EVENT_IN_PROGRESS (stripe)

Status 409. Message: "This event is being handled right now."

Stripe sent an event a second time while the first copy was still being handled. Stripe sends it again later, so there is nothing to do.

<a id="stripe-invalid-signature"></a>

## STRIPE_INVALID_SIGNATURE (stripe)

Status 400. Message: "The webhook signature is not valid."

The request did not come from Stripe, `webhookSecret` belongs to another endpoint, something changed the body on the way, or the clock is off by more than five minutes. It is also the answer to "thin" events: set the endpoint to snapshot events.

<a id="stripe-no-customer"></a>

## STRIPE_NO_CUSTOMER (stripe)

Status 404. Message: "There is nothing to manage yet. Start a subscription first."

The billing portal needs a Stripe customer, which the first checkout creates.

<a id="stripe-no-subscription"></a>

## STRIPE_NO_SUBSCRIPTION (stripe)

Status 404. Message: "There is no active subscription."

Changing, cancelling and resuming need a subscription that gives access now.

<a id="stripe-not-allowed"></a>

## STRIPE_NOT_ALLOWED (stripe)

Status 403. Message: "You may not manage billing here."

The user is not in that organization, or `authorizeOrganization` refused them. By default owners and admins manage billing and every member may read it.

<a id="stripe-request-failed"></a>

## STRIPE_REQUEST_FAILED (stripe)

Status 502. Message: "The payment provider did not answer as expected. Try again."

Stripe refused the request or could not be reached. The server log has Stripe's error code, such as `resource_missing` for a price id that does not exist.

<a id="stripe-subscription-exists"></a>

## STRIPE_SUBSCRIPTION_EXISTS (stripe)

Status 409. Message: "There is a subscription already. Change its plan instead."

Checkout would start a second subscription. Use `/stripe/change-plan`, or the portal when a payment is overdue.

<a id="stripe-unknown-plan"></a>

## STRIPE_UNKNOWN_PLAN (stripe)

Status 400. Message: "There is no such plan or billing interval."

`plan` must be the name of one of your plans, and `interval` a key of its `prices`.

<a id="webhook-delivery-in-progress"></a>

## WEBHOOK_DELIVERY_IN_PROGRESS (webhooks)

Status 409. Message: "This delivery is being sent right now. Try again in a minute."

You asked to replay a delivery while an attempt was still running. Sending it twice at once would help nobody, so wait for the attempt to finish.

<a id="webhook-invalid-events"></a>

## WEBHOOK_INVALID_EVENTS (webhooks)

Status 400. Message: "List 1 to 50 event types, like user.created, user.* or *."

The endpoint listed no events, more than 50, or a badly formed one. Use types like `user.created`, `user.*` or `*`.

<a id="webhook-limit-reached"></a>

## WEBHOOK_LIMIT_REACHED (webhooks)

Status 400. Message: "There are already as many webhook endpoints as allowed."

The app or organization already has `maximumEndpoints` endpoints.

<a id="webhook-not-found"></a>

## WEBHOOK_NOT_FOUND (webhooks)

Status 404. Message: "No such webhook endpoint or delivery."

No endpoint or delivery has that id in that scope.

<a id="webhook-url-not-allowed"></a>

## WEBHOOK_URL_NOT_ALLOWED (webhooks)

Status 400. Message: "Use a public https URL for the webhook endpoint."

The URL is not a public https URL, or it is not allowed by the plugin's options. Private addresses are refused so webhooks cannot reach internal services.

<a id="email-link-not-allowed"></a>

## EMAIL_LINK_NOT_ALLOWED (email-templates)

Status 400. The message names the value or field that was refused.

The link for an email is not a valid https URL, has a user name or password in it, or points outside `trustedOrigins` when that is set. The message says which. Links are checked so an email can never send people to another site.

<a id="email-invalid-values"></a>

## EMAIL_INVALID_VALUES (email-templates)

Status 400. The message names the value or field that was refused.

A value the email needs is missing or malformed, such as the link, the code or a number of minutes. The message names the value.

<a id="email-invalid-locale"></a>

## EMAIL_INVALID_LOCALE (email-templates)

Status 400. The message names the value or field that was refused.

A custom locale is malformed: its code is not a valid language code, or its direction is not `ltr` or `rtl`.

<a id="email-invalid-message"></a>

## EMAIL_INVALID_MESSAGE (email-templates)

Status 400. The message names the value or field that was refused.

A sender option or a message field is malformed: an address is not valid, the subject or a header value has a line break, or a header is one that cannot be set. Line breaks are refused so a message cannot inject extra headers.

<a id="email-send-failed"></a>

## EMAIL_SEND_FAILED (email-templates)

Status 502. Message: "The email could not be sent."

The email provider refused the message or could not be reached. The error's `cause` holds the provider's name and, for the HTTP senders, the status, or `timeout` or `network`. The provider's own answer is never read, because it can hold personal data, so look in the provider's dashboard. Then check its credentials and status.

<a id="client-metadata-unavailable"></a>

## CLIENT_METADATA_UNAVAILABLE (jwt)

Status 503.

An app signed in with the URL of its metadata document as its client id (`oidcProvider.clientIdMetadata`), and that document could not be fetched just now: the host did not answer, its name could not be looked up, or it answered with a server error. Nothing is remembered, so the app can try again. Token routes answer with the OAuth error `temporarily_unavailable`.
