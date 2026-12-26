/** Names that mean "signed in with an email and password" rather than a linked account. */
const CREDENTIAL = new Set([
  'credential',
  'credentials',
  'email',
  'password',
  'auth0',
  'username-password',
  'phone',
  'anonymous',
])

/** What other systems call a provider, by the id Authward uses for it. */
const NAMES: Readonly<Record<string, readonly string[]>> = {
  google: ['google-oauth2', 'google_one_tap', 'google-one-tap'],
  microsoft: ['windowslive', 'azure', 'azure-ad', 'azure-ad-b2c', 'microsoft-entra-id', 'waad'],
  x: ['twitter', 'x_twitter'],
  linkedin: ['linkedin_oidc', 'linkedin-openid'],
  slack: ['slack_oidc', 'slack-openid'],
}

const ALIASES: ReadonlyMap<string, string> = new Map(
  Object.entries(NAMES).flatMap(([id, names]) => names.map((name): [string, string] => [name, id])),
)

/**
 * The Authward provider id for a provider name from another system, or `null` for
 * email and password, which becomes the credential account instead. An unknown name is kept
 * without the `oauth_` prefix and `.com` ending some systems add, for providers of your own.
 */
export function mapProvider(name: string): string | null {
  const key = name
    .trim()
    .toLowerCase()
    .replace(/^oauth_/, '')
    .replace(/\.com$/, '')
  if (CREDENTIAL.has(key)) return null
  return ALIASES.get(key) ?? key
}
