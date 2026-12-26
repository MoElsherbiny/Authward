# Auth0

Auth0 signs people in with OpenID Connect. It has no built-in SCIM client, and its ID token
carries groups only if an Action adds them.

## Sign-in

1. In the Auth0 dashboard, open **Applications**, then **Create Application**, and choose
   **Regular Web Applications**.
2. On **Settings**, set **Allowed Callback URLs** to the redirect URI you were given.
3. Copy the **Domain**, **Client ID** and **Client Secret**.
4. Under **Connections**, turn on only the connections your staff use, such as your enterprise
   connection.

The issuer is `https://<your-tenant>.auth0.com/` with the trailing slash, or your custom domain.

## Roles from groups

Auth0 needs a namespaced claim. Under **Actions**, add a **Login** action:

```js
exports.onExecutePostLogin = async (event, api) => {
  const roles = event.authorization?.roles ?? []
  api.idToken.setCustomClaim('https://your-app.com/groups', roles)
}
```

Then set `groupsClaim: 'https://your-app.com/groups'` and map the role names.

## Provisioning

Without SCIM, users are created at their first sign-in, and you remove leavers in the app. Blocking
a user in Auth0 stops new sign-ins, but sessions they already have last until they expire.

## Check it

- A test user signs in and lands in the right organization.
- A blocked user can't start a new sign-in.
