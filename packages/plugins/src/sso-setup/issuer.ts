import { isPublicHttpsUrl } from '../shared/public-url'
import { setupError } from './errors'
import type { ResolvedSsoSetup } from './settings'

/**
 * Refuses an issuer the server shouldn't fetch: anything but https on the default port, an
 * IP address, a private name like `localhost` or `*.internal`, or a host outside
 * `issuerHosts`. The SSO plugin then reads the issuer's OpenID configuration.
 * @throws AuthwardError SSO_SETUP_ISSUER_NOT_ALLOWED
 */
export function checkIssuerHost(settings: ResolvedSsoSetup, issuer: unknown): void {
  if (issuer === undefined) return
  if (!isPublicHttpsUrl(issuer, settings.issuerHosts))
    throw setupError('SSO_SETUP_ISSUER_NOT_ALLOWED')
}
