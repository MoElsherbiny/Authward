# 0008: HTTP and auth.api share one pipeline

- Status: Accepted (Amended 2026-12-23)
- Date: 2026-12-20

## Context

Every endpoint can be called over HTTP through `auth.handler` and on the server through
`auth.api`. If the two paths ran different code, a hook, a validation rule or an error
could behave one way in a browser and another way in a server action, and security checks
could be skipped on one of them.

## Decision

Both paths build the same call input and run it through one function, `runEndpoint`:
before hooks, Standard Schema validation, the handler, then after hooks. HTTP adds only
what is specific to HTTP: base path and routing, body parsing with a size limit, and
turning the result or error into a `Response`. Unknown errors become `INTERNAL_ERROR` on
both paths, and their detail is logged, never sent.

### Amendment (2026-12-23): Exact telemetry, logging, CSRF & rate-limit boundary

To preserve strict parity without breaking trusted server-side workflows, the exact boundary
between `auth.handler` (HTTP) and `auth.api` (server) is:

| Concern                                                         | `auth.handler` (HTTP)                                          | `auth.api` (server)                                                                                    |
| --------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| **Hooks, schema validation, handler, error mapping**            | Shared `runEndpoint`                                           | Shared `runEndpoint`                                                                                   |
| **Telemetry spans/metrics (`instruments.startRequest`)**        | Recorded with HTTP method & canonical `routePath`              | Recorded with endpoint method & canonical `routePath`                                                  |
| **Failure logging (`>= 500` error, `403` access-denied warn)**  | Logged via redacting logger                                    | Logged via redacting logger                                                                            |
| **Base-path routing, canonical slash rejection, `maxBodySize`** | Enforced before `runEndpoint`                                  | Not applicable (direct typed JS call)                                                                  |
| **Per-IP HTTP rate limiting (`deps.limiter.check`)**            | Enforced on canonical `match.endpoint.path`                    | Bypassed (trusted server call; per-account lockout and OTP attempt budgets still run inside endpoints) |
| **CSRF Origin check**                                           | Enforced on unsafe HTTP methods                                | Skipped when called without an HTTP `request`                                                          |
| **`serverOnly: true` endpoints**                                | Excluded from HTTP router (`404`) and `@authward/client` types | Callable on `auth.api`                                                                                 |

## Consequences

Tests assert identical business results, error codes, telemetry recording, and `403`/`500`
logging across both paths, while keeping HTTP transport defenses (body limits, CSRF, IP rate
limits, and `serverOnly` isolation) cleanly scoped to the HTTP boundary.
