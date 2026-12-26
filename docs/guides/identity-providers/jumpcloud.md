# JumpCloud

JumpCloud signs people in with a custom OpenID Connect app and can provision them with SCIM from
the same app.

## Sign-in

1. In the JumpCloud Admin Portal, open **SSO Applications**, then **Add New Application**, and
   choose **Custom Application**.
2. Pick **Manage Single Sign-On (SSO)** with **OIDC**, and **Export users to this app (Identity
   Management)** if you want SCIM.
3. On the **SSO** tab, set **Redirect URIs** to the redirect URI you were given, and **Login URL**
   to your app's sign-in page.
4. Set **Client Authentication Type** to **Client Secret Basic**.
5. Under **Attribute Mapping**, add `email` from the user's email and turn on **Include group
   attribute** with the name `groups`.
6. Save. JumpCloud shows the **Client ID** and **Client Secret** once.

The issuer is `https://oauth.id.jumpcloud.com/`.

## Roles from groups

With the group attribute on, JumpCloud sends the names of the user groups bound to the app. Set
`groupsClaim: 'groups'` and map the names to roles.

## Provisioning with SCIM

1. On the app's **Identity Management** tab, choose **SCIM 2.0**.
2. Set **Base URL** to the SCIM base URL and **Token Key** to the `scim_…` token.
3. Choose **Test Connection**, then **Activate**.
4. Under **User Groups**, bind the groups that should have access. Their members are pushed.

## Check it

- A test user signs in and lands in the right organization.
- Suspending the user in JumpCloud ends their sessions after the next push.
