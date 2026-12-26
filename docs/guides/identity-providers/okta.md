# Okta

Okta can sign people in with OpenID Connect and keep them in sync with SCIM. Both live on one app
integration.

## Sign-in

1. In the Okta Admin Console, open **Applications**, then **Create App Integration**.
2. Choose **OIDC - OpenID Connect** and **Web Application**.
3. Set **Sign-in redirect URIs** to the redirect URI you were given, such as
   `https://your-app.com/api/auth/sso/callback/acme`.
4. Under **Assignments**, give the app to the people or groups who should sign in.
5. Save, then send the app's **Client ID** and **Client secret** over a secure channel.

The issuer is your Okta domain, such as `https://acme.okta.com`. If you use a custom
authorization server, the issuer is its URL instead, such as
`https://acme.okta.com/oauth2/default`.

## Roles from groups

On the app's **Sign On** tab, edit **OpenID Connect ID Token** and set a **Groups claim** named
`groups`, with a filter such as **Starts with** `App-`. Okta then sends matching group names in the
ID token. Give the app `groupsClaim: 'groups'` and map the names to roles.

Keep the filter narrow, so the ID token stays small.

## Provisioning with SCIM

1. On the app's **General** tab, edit **App Settings** and set **Provisioning** to **SCIM**.
2. On the new **Provisioning** tab, set:
   - **SCIM connector base URL:** the SCIM base URL you were given
   - **Unique identifier field for users:** `userName`
   - **Supported provisioning actions:** Push New Users, Push Profile Updates, Push Groups
   - **Authentication Mode:** HTTP Header, with the `scim_…` token as the bearer token
3. Choose **Test Connector Configuration**. It should find Users and Groups.
4. Under **To App**, turn on **Create Users**, **Update User Attributes** and **Deactivate
   Users**.
5. To send groups, open **Push Groups** and add the groups that map to roles.

## Sign-in with SAML

Use this instead of OpenID Connect when the customer asks for SAML. Give IT the ACS URL and entity
ID from [SAML single sign-on](../../api/saml.md), such as
`https://your-app.com/api/auth/saml/acs/acme` and
`https://your-app.com/api/auth/saml/metadata/acme`.

1. In the Okta Admin Console, open **Applications**, then **Create App Integration**, and choose
   **SAML 2.0**.
2. Set **Single sign-on URL** to the ACS URL and **Audience URI (SP Entity ID)** to the entity ID.
   Leave **Use this for Recipient URL and Destination URL** on.
3. Set **Name ID format** to **EmailAddress** and **Application username** to **Email**.
4. Under **Attribute Statements**, add `displayName` from `user.displayName`. Under **Group
   Attribute Statements**, add `groups` with a filter such as **Starts with** `App-`.
5. Leave **Response** and **Assertion Signature** at **Signed**, with **RSA-SHA256**.
6. Finish, assign the app to people or groups, then open the **Sign On** tab and copy the
   **Metadata URL** or download the metadata XML.

Read the metadata with `parseSamlMetadata`, then create the connection with
`attributeMapping: { groups: 'groups', name: 'displayName' }` and map group names to roles.

## Check it

- A test user signs in and lands in the right organization.
- Unassigning the user in Okta ends their sessions within a few seconds of the push.
- Pushing a group that maps to `admin` changes the member's role.

Okta's usernames must be emails on a domain the organization verified, or the push fails with
`invalidValue`.
