# Microsoft Entra ID

Entra ID (formerly Azure AD) can sign people in with OpenID Connect and provision them with SCIM.
Sign-in uses an app registration. Provisioning uses an enterprise application.

## Sign-in

1. In the Microsoft Entra admin center, open **App registrations**, then **New registration**.
2. Choose **Accounts in this organizational directory only**.
3. Add a **Web** redirect URI: the one you were given, such as
   `https://your-app.com/api/auth/sso/callback/acme`.
4. Under **Certificates & secrets**, make a client secret. Note when it expires: sign-in stops on
   that day unless you rotate it and send the new one.
5. Under **Token configuration**, add the optional `email` claim to the ID token.
6. Send the **Application (client) ID** and the secret's **Value** over a secure channel.

The issuer is `https://login.microsoftonline.com/<tenant-id>/v2.0`, with your **Directory
(tenant) ID**. Don't use `common` or `organizations`: those mean any tenant.

To limit who can sign in, open the matching **Enterprise application**, set **Assignment
required** to **Yes**, and assign users or groups.

## Roles from groups

Entra ID sends group **object IDs**, not names. Under **Token configuration**, choose **Add groups
claim** and **Groups assigned to the application**. Then map IDs to roles:

```ts
await auth.api.updateSsoConnection({
  body: { id: connectionId, roleMapping: { '5f1c…-admins-object-id': 'admin' } },
})
```

For readable names, use **App roles** instead. Define roles such as `Admin` on the app
registration, assign them to groups, and set `groupsClaim: 'roles'`.

## Provisioning with SCIM

1. Open the **Enterprise application**, then **Provisioning**, and set the mode to **Automatic**.
2. Set **Tenant URL** to the SCIM base URL and **Secret Token** to the `scim_…` token.
3. Choose **Test Connection**.
4. Under **Mappings**, keep `userPrincipalName` (or `mail`) to `userName` and `objectId` to
   `externalId`.
5. Set **Scope** to **Sync only assigned users and groups**, then turn provisioning **On**.

Entra ID runs a cycle about every 40 minutes. Use **Provision on demand** to push one user now.

## Sign-in with SAML

Use this instead of OpenID Connect when the customer asks for SAML. Give IT the ACS URL and entity
ID from [SAML single sign-on](../../api/saml.md), such as
`https://your-app.com/api/auth/saml/acs/acme` and
`https://your-app.com/api/auth/saml/metadata/acme`.

1. In the Microsoft Entra admin center, open **Enterprise applications**, then **New
   application**, **Create your own application**, and choose **Integrate any other application
   you don't find in the gallery**.
2. Open **Single sign-on** and choose **SAML**.
3. Under **Basic SAML Configuration**, set **Identifier (Entity ID)** to the entity ID and **Reply
   URL (Assertion Consumer Service URL)** to the ACS URL.
4. Under **Attributes & Claims**, set the **Unique User Identifier (Name ID)** to `user.mail` with
   the **Email address** format. Add a **group claim** for **Groups assigned to the application**.
5. Under **SAML Certificates**, keep **Signing Option** at **Sign SAML assertion** and the
   algorithm at **SHA-256**, then download **Federation Metadata XML**.
6. Under **Users and groups**, assign the people or groups who should sign in.

Read the metadata with `parseSamlMetadata`. Entra sends group object IDs, not names, in the claim
`http://schemas.microsoft.com/ws/2008/06/identity/claims/groups`. Set that as
`attributeMapping.groups` and use the IDs as `roleMapping` keys. The email and display name
claims are read without a mapping.

## Check it

- A test user signs in and lands in the right organization.
- Removing the user's assignment, or blocking sign-in, ends their sessions on the next cycle.
- Entra ID's own SCIM validator passes. It finds groups with `excludedAttributes=members`, which
  Authward supports.
