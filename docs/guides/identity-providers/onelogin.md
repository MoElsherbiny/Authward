# OneLogin

OneLogin signs people in with its OpenID Connect connector. Provisioning with SCIM uses a separate
SCIM connector, so you set up two apps.

## Sign-in

1. In OneLogin, open **Applications**, then **Add App**, and pick **OpenId Connect (OIDC)**.
2. On the **Configuration** tab, set **Redirect URI's** to the redirect URI you were given.
3. On the **SSO** tab, set **Token Endpoint** authentication to **POST** or **Basic**, then copy
   the **Client ID** and **Client Secret**.
4. Assign the app to users, or to a role your users have.

The issuer is `https://<subdomain>.onelogin.com/oidc/2`.

## Roles from groups

On the **Parameters** tab, edit **Groups** and choose which user field to send, such as **User
Roles** with **Semicolon Delimited input** turned off. OneLogin then sends a `groups` claim. Set
`groupsClaim: 'groups'` and map the names to roles.

## Provisioning with SCIM

1. Add a second app: **SCIM Provisioner with SAML (SCIM v2 Enterprise)**. You won't use its SAML
   side.
2. On its **Configuration** tab, set **SCIM Base URL** to the SCIM base URL and **SCIM Bearer
   Token** to the `scim_…` token. Set **SCIM JSON Template** so `userName` is the user's email.
3. Choose **Enable** under **API Connection**.
4. On the **Provisioning** tab, turn on **Enable provisioning**, and choose what happens when a
   user is deleted or suspended: **Suspend** sends `active: false`.
5. Assign the app to the same users or roles as the sign-in app.

## Check it

- A test user signs in through the OIDC app and lands in the right organization.
- Suspending the user ends their sessions after OneLogin's next push.
