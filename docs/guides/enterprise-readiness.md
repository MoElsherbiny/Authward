# Enterprise readiness checklist

Large customers send a security questionnaire before they sign. This checklist lists what they
usually ask about, the Authward piece that answers it, and how to check it is set up. Work
through it before your first enterprise deal, and again before each yearly review.

## Sign-in

- [ ] **Single sign-on:** add `organization()` and `sso()`. Each customer verifies its email
      domain with a DNS TXT record, then connects its identity provider with OpenID Connect.
      Send their IT team the guide for their provider from
      [Set up SSO and SCIM](identity-providers/README.md).
- [ ] **Only verified domains:** check that an email on a domain the organization didn't verify
      is refused with `sso_email_not_allowed`, even through the customer's own provider.
- [ ] **SAML:** for customers whose identity provider speaks SAML, add the
      [`saml` plugin](../api/saml.md). It uses the same verified domains.
- [ ] **SSO only:** `requireSso` on for customers who ask for it, with a second factor for their
      owners, who can still sign in another way. See [require SSO](../api/sso.md#require-sso).
- [ ] **Domains:** `recheckSsoDomains` runs daily, and `sso.domain-record-missing` reaches someone.
- [ ] **Self-service setup:** to let a customer's IT team set up SSO and SCIM themselves, add the
      [setup portal](../api/sso-setup.md). IT prepares everything, and an admin of the organization
      approves it.
- [ ] **Two-factor:** add `twoFactor()`. Turn it on for every admin, and offer it to every user
      who signs in with a password.
- [ ] **Passkeys:** add `passkey()` so users can sign in without a password at all.
- [ ] **Brute force:** keep rate limits on, and set `advanced.ipAddressHeaders` so they see the
      real client address. Add `haveIBeenPwned()` to refuse known breached passwords.

## Joining and leaving

- [ ] **Provisioning:** add `scim()` and give each customer a SCIM token. Mount every method on the
      auth route, not only GET and POST, or [removing a leaver fails](../api/scim.md#mounting).
      Check that a user IT adds appears in the right organization.
- [ ] **Deprovisioning:** deactivate a test user in the customer's provider. Check that their
      sessions end at once and every sign-in is refused with `SIGN_IN_BLOCKED`. This is the
      question security teams ask most.
- [ ] **Roles from the directory:** set `roleMapping` on the connection or `groupRoles` on
      `scim()`, so access follows the customer's groups. Check that no mapping can make someone
      an owner.
- [ ] **Leavers without SCIM:** for providers without SCIM, such as Google Workspace, write down
      how the customer removes a leaver in your app.

## Sessions

- [ ] **Session length:** set `session.expiresIn` and `session.updateAge` to what your
      customers' policies ask, often 8 to 24 hours for staff tools.
- [ ] **Sign out everywhere:** check that a user can end their other sessions, and an admin can
      end anyone's.
- [ ] **Fresh sign-in for risky steps:** check that changing a password, email or second factor
      asks for a recent sign-in.

## Records

- [ ] **Audit log:** add `auditLog({ retentionDays })` with a period that fits the customer's
      contract, often one year. Check that sign-ins, role changes, SSO and SCIM changes all
      appear, and that an admin can export them as CSV.
- [ ] **No secrets in logs:** check your log drain for tokens, codes and passwords. Authward
      never logs them, but your own middleware might.

## Keys and secrets

- [ ] **Your secret:** 32 or more random characters from `npx @authward/cli secret`, in a secret
      manager. Write down how you rotate it.
- [ ] **Customer secrets:** SSO client secrets are sealed with your secret before they are
      stored, and SCIM tokens are kept only as hashes. Write down how a customer rotates each one:
      `updateSsoConnection` for a client secret, a new token then `deleteScimToken` for SCIM.
- [ ] **Token lifetimes:** check `scim({ tokenLifetime })` and remind customers before their
      tokens expire.

## Paperwork

- [ ] **Threat model:** share the [threat model](../security/threat-model.md) with customers who
      ask how authentication is protected.
- [ ] **Incident plan:** follow [Operating Authward](operating-authward.md) for what to do when
      a secret leaks or an account is taken over.
- [ ] **Subprocessors:** list who handles your users' data: your host, database, email sender
      and any identity provider.
