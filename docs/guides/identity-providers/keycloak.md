# Keycloak

Keycloak signs people in with OpenID Connect. It has no built-in SCIM client, so users are created
at their first sign-in.

## Sign-in

1. In the Keycloak admin console, pick your realm, open **Clients**, then **Create client**.
2. Set **Client type** to **OpenID Connect** and choose a **Client ID**, such as `your-app`.
3. Turn on **Client authentication**, and keep **Standard flow** on. Turn off **Direct access
   grants** and **Implicit flow**.
4. Set **Valid redirect URIs** to the exact redirect URI you were given. Don't use a wildcard.
5. Under **Advanced**, set **Proof Key for Code Exchange Code Challenge Method** to **S256**.
6. On the **Credentials** tab, copy the **Client secret**.

The issuer is `https://<keycloak-host>/realms/<realm>`.

## Roles from groups

1. On the client, open **Client scopes**, then the dedicated scope, and **Add mapper**, **By
   configuration**, **Group Membership**.
2. Set **Token Claim Name** to `groups`, turn off **Full group path**, and turn on **Add to ID
   token**.

Set `groupsClaim: 'groups'` and map the group names to roles.

## Provisioning

Without SCIM, remove leavers in the app as well as in Keycloak. Disabling a user in Keycloak stops
new sign-ins, but sessions they already have last until they expire. Community SCIM extensions
for Keycloak exist; test one against your staging app before you rely on it.

## Check it

- A test user signs in and lands in the right organization.
- A disabled user can't start a new sign-in.
