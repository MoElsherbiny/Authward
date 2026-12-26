const NAME = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/
const PRIVATE_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.lan',
  '.home.arpa',
  '.corp',
  '.intranet',
]

function isPrivateName(host: string): boolean {
  return host === 'localhost' || PRIVATE_SUFFIXES.some((suffix) => host.endsWith(suffix))
}

function allowedBy(hosts: readonly string[] | null, host: string): boolean {
  return hosts === null || hosts.some((item) => host === item || host.endsWith(`.${item}`))
}

/**
 * Whether the server may call a URL: `https` on the default port, no user name or password,
 * and a public host name. IP addresses and private names like `localhost` or `*.internal`
 * are refused, and so is any host outside `hosts` when it is given. A public name that
 * resolves to a private address can't be caught here, so run the server where it can't reach
 * internal services.
 */
export function isPublicHttpsUrl(value: unknown, hosts: readonly string[] | null = null): boolean {
  let url: URL
  try {
    url = new URL(String(value))
  } catch {
    return false
  }
  const host = url.hostname.toLowerCase()
  const plain = url.protocol === 'https:' && url.port === '' && !url.username && !url.password
  return plain && NAME.test(host) && !isPrivateName(host) && allowedBy(hosts, host)
}
