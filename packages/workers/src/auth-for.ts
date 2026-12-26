/** The header Cloudflare puts the visitor's IP in. Pass it as `advanced.ipAddressHeaders`. */
export const CLOUDFLARE_IP_HEADERS: readonly string[] = ['cf-connecting-ip']

/**
 * Builds Authward once per Worker `env`, since bindings like D1 and KV arrive with each
 * request. The instance is reused while the isolate lives.
 * @example
 * const getAuth = workersAuth((env: Env) => createAuth({ database: d1Adapter(env.DB) }))
 * export default { fetch: (request, env) => getAuth(env).handler(request) }
 */
export function workersAuth<Env extends object, A>(create: (env: Env) => A): (env: Env) => A {
  const cache = new WeakMap<Env, A>()
  return (env) => {
    const found = cache.get(env)
    if (found !== undefined) return found
    const auth = create(env)
    cache.set(env, auth)
    return auth
  }
}
