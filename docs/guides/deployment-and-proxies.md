# Deployment and reverse proxies

How to put Authward behind a CDN, reverse proxy or serverless platform without breaking cookies,
CSRF checks, rate limits or OAuth callbacks.

## What every deployment needs

Set these four things before you serve real traffic:

1. **`AUTH_SECRET`:** a 32+ character random secret from `npx @authward/cli secret`, stored in your
   host's secret manager.
2. **`baseURL` (or `AUTH_URL`):** your exact public HTTPS origin, such as
   `https://app.example.com`. Behind a proxy that terminates TLS, your server sees `http://`, so
   `baseURL` tells Authward to issue `__Host-` `Secure` cookies and build HTTPS email and OAuth
   callback links.
3. **`advanced.ipAddressHeaders` (and `trustedProxies` when needed):** the header your host or
   proxy overwrites with the client IP. Without it, everyone behind a proxy shares one looser rate
   limit on sign-in paths and has none elsewhere.
4. **Shared storage for rate limits and sessions** on serverless or multi-instance hosts: set
   `rateLimit.storage: 'database'` or configure [`secondaryStorage`](shared-storage.md).

Run `npx @authward/cli doctor --production` in CI with your production settings to catch mistakes
before deploying.

## Client IP headers by host

`CLIENT_IP_HEADERS` from `@authward/core` names the header each managed host overwrites itself.
Never list a header that clients can spoof, and make sure nobody can reach your origin server
around the proxy.

| Platform                 | `advanced.ipAddressHeaders`    | `trustedProxies`             |
| ------------------------ | ------------------------------ | ---------------------------- |
| Vercel                   | `CLIENT_IP_HEADERS.vercel`     | default (`1`)                |
| Cloudflare Workers / CDN | `CLIENT_IP_HEADERS.cloudflare` | default (`1`)                |
| Fly.io                   | `CLIENT_IP_HEADERS.fly`        | default (`1`)                |
| Netlify                  | `CLIENT_IP_HEADERS.netlify`    | default (`1`)                |
| AWS CloudFront           | `CLIENT_IP_HEADERS.cloudfront` | default (`1`)                |
| Nginx / Caddy (1 proxy)  | `['x-real-ip']`                | default (`1`)                |
| AWS ALB (1 proxy)        | `['x-forwarded-for']`          | `1` (or your VPC CIDR range) |
| CDN + load balancer (2+) | `['x-forwarded-for']`          | `2` or proxy IP/CIDR ranges  |

```ts
import { CLIENT_IP_HEADERS, createAuth } from '@authward/core'

export const auth = createAuth({
  database,
  baseURL: 'https://app.example.com',
  advanced: {
    ipAddressHeaders: CLIENT_IP_HEADERS.vercel,
  },
})
```

With a chain of proxies that append to `x-forwarded-for`, pass either the exact number of proxies
you run or their IP ranges so Authward picks the last address none of your proxies added:

```ts
import { createAuth } from '@authward/core'

export const auth = createAuth({
  database,
  baseURL: 'https://app.example.com',
  advanced: {
    ipAddressHeaders: ['x-forwarded-for'],
    trustedProxies: ['10.0.0.0/8', '172.16.0.0/12'],
  },
})
```

## Platform recipes

### Vercel and Next.js

- Set `AUTH_SECRET` and `AUTH_URL=https://app.example.com` in your Vercel project settings.
- Use `CLIENT_IP_HEADERS.vercel` so rate limits read `x-vercel-forwarded-for`.
- Pass `waitUntil` from `@vercel/functions` (or `after` from `next/server`) to `advanced.waitUntil`
  so emails, webhooks and audit log forwarding finish after the response is sent.
- For preview deployments that need social sign-in, configure [`oauthProxy`](../api/social.md#preview-deployments)
  so previews share production's registered callback URL.

```ts
import { CLIENT_IP_HEADERS, createAuth } from '@authward/core'
import { waitUntil } from '@vercel/functions'

export const auth = createAuth({
  database,
  baseURL: process.env.AUTH_URL,
  advanced: {
    ipAddressHeaders: CLIENT_IP_HEADERS.vercel,
    waitUntil,
  },
  rateLimit: { storage: 'database' },
})
```

### Cloudflare Workers and Cloudflare Tunnel

- On Workers, use [`@authward/workers`](../api/workers.md) with `d1Adapter`, `durableObjectStorage`,
  `durableObjectRateLimit`, `CLOUDFLARE_IP_HEADERS`, and `waitUntil` from `cloudflare:workers`.
- Enable `compatibility_flags: ["nodejs_compat"]` in `wrangler.jsonc` so password hashing uses
  native scrypt, and run on a paid Workers plan if you use password sign-in (hashing needs more CPU
  than the 10 ms free limit).
- Behind **Cloudflare Tunnel** (`cloudflared`) in front of a Node.js server, lock the origin down
  so it accepts connections only from `cloudflared`, set `baseURL` to your HTTPS hostname, and use
  `CLIENT_IP_HEADERS.cloudflare`.

```ts
import { CLIENT_IP_HEADERS, createAuth } from '@authward/core'
import { waitUntil } from 'cloudflare:workers'

export const auth = createAuth({
  database,
  baseURL: 'https://app.example.com',
  advanced: {
    ipAddressHeaders: CLIENT_IP_HEADERS.cloudflare,
    waitUntil,
  },
})
```

### Fly.io

- Fly's edge proxy sets `fly-client-ip` on every request; use `CLIENT_IP_HEADERS.fly`.
- Run `fly secrets set AUTH_SECRET=...` and set `AUTH_URL=https://app.example.com` in `fly.toml`.
- If you run more than one Fly Machine, back sessions and rate limits with
  [Redis](../guides/shared-storage.md) or set `rateLimit.storage: 'database'`.
- On a long-running Node.js server, pass `(promise) => void promise` to `advanced.waitUntil` so
  slow email sends never hold up responses or leak account existence by timing.

### Nginx

Overwrite `X-Real-IP` and forward `Host` and `X-Forwarded-Proto` so your backend never trusts a
client-supplied header. Allow only Nginx to reach your app's loopback port.

```nginx
server {
  listen 443 ssl http2;
  server_name app.example.com;

  add_header Strict-Transport-Security "max-age=63072000; includeSubDomains; preload" always;

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

In Authward, set `baseURL: 'https://app.example.com'` and `advanced: { ipAddressHeaders: ['x-real-ip'] }`.
When using `@authward/node`, pass `{ trustProxy: true }` to `toNodeHandler(auth, { trustProxy: true })`
so `X-Forwarded-Proto` is honored when `baseURL` is dynamic.

### Caddy

Caddy terminates TLS automatically and sets `X-Forwarded-For` and `X-Forwarded-Proto`. Set
`X-Real-IP` explicitly so a client cannot forge it:

```caddyfile
app.example.com {
  header Strict-Transport-Security "max-age=63072000; includeSubDomains; preload"
  reverse_proxy 127.0.0.1:3000 {
    header_up X-Real-IP {remote_host}
  }
}
```

In Authward, set `baseURL: 'https://app.example.com'` and `advanced: { ipAddressHeaders: ['x-real-ip'] }`.

### AWS ALB

An Application Load Balancer appends the connecting client IP to `X-Forwarded-For` and sets
`X-Forwarded-Proto`. Restrict the app's security group so only the ALB can reach it.

- **ALB directly to the internet:** use `ipAddressHeaders: ['x-forwarded-for']` with
  `trustedProxies: 1` (the default).
- **CloudFront in front of an ALB:** CloudFront adds `cloudfront-viewer-address` and appends to
  `x-forwarded-for`. Either use `CLIENT_IP_HEADERS.cloudfront` (verifying a shared secret header so
  the ALB accepts traffic only from CloudFront) or set `trustedProxies: 2`.
- Point the ALB target group health check at `GET /api/auth/ok` (liveness) or `GET /api/auth/ready`
  (checks database and secondary storage).

## Multiple hosts, `trustedOrigins` and CORS

### Same site, different subdomains

When your frontend is at `https://app.example.com` and Authward runs at `https://api.example.com`:

1. Set `baseURL: 'https://api.example.com'` and `trustedOrigins: ['https://app.example.com']`.
2. Turn on `advanced.crossSubDomainCookies` with the shared parent domain so the session cookie
   travels between both subdomains (cookies switch from `__Host-` to `__Secure-` with `Domain`).
3. Add CORS middleware in your framework before the auth routes, naming the exact origin (browsers
   refuse `*` with credentials) and enabling credentials.

```ts
import { createAuth } from '@authward/core'

export const auth = createAuth({
  database,
  baseURL: 'https://api.example.com',
  trustedOrigins: ['https://app.example.com'],
  advanced: {
    crossSubDomainCookies: { enabled: true, domain: 'example.com' },
  },
})
```

```ts
// Example in Express: configure CORS before mounting toNodeHandler(auth).
app.use(
  '/api/auth',
  cors({
    origin: 'https://app.example.com',
    credentials: true,
    exposedHeaders: ['set-auth-token'], // only needed if session.bearer is true
  }),
)
```

Authward itself sends CORS headers only on cookie-free protocol routes (`/jwks`, `/oauth2/token`,
`/device/token`, and OpenID Connect discovery/token endpoints). Every other route relies on your
framework or proxy for CORS.

### Different sites (cross-site)

`SameSite=Lax` cookies never travel between two different registrable domains, such as
`https://app.vercel.app` calling `https://api.fly.dev`, regardless of CORS headers. In order of
preference:

1. Put both on subdomains of one domain you own, or proxy `/api/auth/*` through your frontend host.
2. Set `advanced.cookies: { sameSite: 'none', partitioned: true }` (requires HTTPS) so browsers
   send a partitioned cookie (CHIPS) scoped to the top-level site.
3. Enable `session.bearer: true` and expose `set-auth-token` in `Access-Control-Expose-Headers`
   (weaker in browsers because page scripts can read the token).

Always add the frontend origin to `trustedOrigins` so state-changing requests pass the CSRF Origin
check.

### Serving multiple hostnames from one app

When one deployment serves multiple tenant subdomains or custom domains, pass `{ allowed, fallback }`
or a resolver function to `baseURL` and `trustedOrigins`. Never echo an unchecked `Host` header.
See [Several hosts](../api/core.md#several-hosts).

## Security headers and HSTS

Authward sets `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`,
`Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`,
`Referrer-Policy: no-referrer`, and `X-Frame-Options: DENY` on auth JSON responses and redirects.

Your reverse proxy or web server should still send:

- **`Strict-Transport-Security`** (`max-age=63072000; includeSubDomains; preload`) on HTTPS
  responses once you are ready to require HTTPS across the domain.
- **HTTPS redirects** (`301` or `308`) for plain HTTP traffic so browsers never submit credentials
  unencrypted.

## Serverless database pooling

Serverless functions and edge isolates open many short-lived connections under load.

- **PostgreSQL on Vercel / Lambda / Fly:** connect through a transaction pooler (PgBouncer,
  Supabase pooler, or Neon pooled URL) and cap `max` connections per process (for example `max: 5`).
- **Cloudflare Workers:** do not keep a global PostgreSQL pool across requests. Use Cloudflare D1
  (`d1Adapter`), Hyperdrive, or an HTTP driver (`drizzleAdapter(db, { provider: 'pg', transactions: false })`),
  or open and close a per-request pool inside `waitUntil`.
- **Rate limits and lockout:** never rely on in-memory counters across multiple instances. Set
  `rateLimit.storage: 'database'` or configure [shared storage with Redis](shared-storage.md) or
  [Cloudflare Durable Objects](../api/workers.md).

## Background work (`advanced.waitUntil`)

Authward awaits email callbacks by default, which can add latency to sign-up and password reset and
makes timing differences harder to hide. Passing `advanced.waitUntil` lets the server send the HTTP
response immediately while emails, webhooks and audit log forwarding finish in the background:

- **Cloudflare Workers:** `import { waitUntil } from 'cloudflare:workers'`
- **Vercel Functions:** `import { waitUntil } from '@vercel/functions'`
- **Next.js App Router:** `after` from `next/server`
- **Long-running Node.js / Bun / Deno server:** `waitUntil: (promise) => { void promise }`

## Related pages

- [Sessions, cookies and CSRF](../api/sessions.md): cookie prefixes, `SameSite` and `trustedProxies`
- [Operating Authward](operating-authward.md): launch checklist, cron jobs and monitoring
- [Shared storage with Redis](shared-storage.md): sessions and rate limits across servers
- [Cloudflare Workers](../api/workers.md): D1, KV and Durable Objects setup
- [Troubleshooting](../TROUBLESHOOTING.md): fixing `INVALID_ORIGIN`, cookies and CORS errors
