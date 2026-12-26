# Google Workspace

Google Workspace can sign people in with OpenID Connect through a Google OAuth client. It does not
offer SCIM to custom apps, and its ID token carries no groups.

## Sign-in

1. In the Google Cloud console for your Workspace, open **APIs & Services**, then **OAuth consent
   screen**, and set **User type** to **Internal**. Only your Workspace users can then sign in.
2. Under **Credentials**, choose **Create credentials**, then **OAuth client ID**, and pick **Web
   application**.
3. Add the redirect URI you were given to **Authorized redirect URIs**.
4. Send the **Client ID** and **Client secret** over a secure channel.

The issuer is `https://accounts.google.com`. Google uses one issuer for every account, so the
domain check matters: Authward only accepts emails on domains your organization verified, so a
personal Gmail account is refused with `sso_email_not_allowed`.

## Roles

The ID token has no groups, so every new member gets the connection's `defaultRole`. Change roles
in the app, or let SCIM from another provider manage them.

## Provisioning

Google offers automatic provisioning only to apps in its own catalog. For a custom app, users are
created at their first sign-in, and you remove them in the app when they leave. Turn on
`disableSignUp` if only people you invited should get in.

## Sign-in with SAML

Google Workspace can also sign in through SAML, and with SAML it can send group membership. Give
IT the ACS URL and entity ID from [SAML single sign-on](../../api/saml.md), such as
`https://your-app.com/api/auth/saml/acs/acme` and
`https://your-app.com/api/auth/saml/metadata/acme`.

1. In the Google Admin console, open **Apps**, **Web and mobile apps**, then **Add app** and **Add
   custom SAML app**.
2. Give it a name, then on the **Google Identity Provider details** page download the **IdP
   metadata**.
3. On **Service provider details**, set **ACS URL** to the ACS URL and **Entity ID** to the entity
   ID. Leave **Signed response** off, so Google signs the assertion itself, which Authward
   requires. Set **Name ID format** to **EMAIL** and **Name ID** to **Primary email**.
4. Under **Attribute mapping**, map **First name** to `displayName` if you want names. Under
   **Group membership**, pick the groups to send and name the app attribute `groups`.
5. Open **User access** and turn the app on for the right organizational units.

Read the metadata with `parseSamlMetadata`, then create the connection with
`attributeMapping: { groups: 'groups', name: 'displayName' }` and map group names to roles.

## Check it

- A Workspace user signs in and lands in the right organization.
- A personal Google account is refused.
- Suspending the user in Workspace stops new sign-ins. Sessions they already have last until they
  expire, so remove leavers in the app too.
