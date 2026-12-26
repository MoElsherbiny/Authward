# Logs, traces, metrics and health checks

How to see what your auth server is doing in production. Logs are redacted before they leave the
library, traces and metrics carry no personal data, and two health endpoints answer your load balancer.
For a record of who did what, use the [audit log](audit-log.md) instead.

## Logs

```ts
createAuth({
  logger: { level: 'info', format: 'json' },
})
```

| Option     | What it does                                                         |
| ---------- | -------------------------------------------------------------------- |
| `level`    | `debug`, `info`, `warn` (default) or `error`                         |
| `format`   | `pretty` (default) or `json`, one object per line for log collectors |
| `log`      | your own sink, such as pino: `(level, message, data) => void`        |
| `disabled` | turns logging off                                                    |

To send lines to your own logger, pass a function:

```ts
createAuth({
  logger: {
    level: 'info',
    log: (level, message, data) => logger[level](data, message), // `logger` is your pino instance
  },
})
```

Every line is redacted before it reaches the sink, including a custom one:

- Fields whose name contains a word for a secret become `[REDACTED]` at any depth: `password`,
  `passphrase`, `token`, `secret`, `cookie`, `authorization`, `bearer`, `code`, `otp`, `hash`, `salt`,
  `key`, `signature`, `jwt`, `credential` and `recovery`.
- Emails in any text keep only their first letter and domain: `m***@example.com`.
- JWTs and `Bearer` or `Basic` credentials inside text are cut out.
- Errors keep their name and message, never their cause or stack.
- Line breaks and other control characters are escaped, so a request can't forge a log line.

`redact` and `redactText` are exported, so your own logs can use the same rules.

### Request ids

Each request gets an id. Authward takes it from the `x-request-id` header your proxy or
load balancer sets, or makes one, and sends it back in the `x-request-id` response header.
Log lines about a failed request (`Request failed` for a 5xx, `Access denied` for a 403) carry it as
`requestId`, so a user's report can be matched to the log.

An incoming id is used only when it is 1 to 128 letters, digits or `._:-`; anything else
is replaced, so a forged header can't write into your logs. Change the header with
`advanced.requestIdHeader`, or set it to `false` to always make a new id.

Plugins and your own code can bind fields to a logger: `context.logger.child({ requestId })`.

## Traces and metrics

Pass an OpenTelemetry tracer and meter. Authward has no OpenTelemetry dependency: it
uses the small part of the API it needs, so any version of `@opentelemetry/api` works.

```ts
import { metrics, trace } from '@opentelemetry/api'

createAuth({
  telemetry: {
    tracer: trace.getTracer('authward'),
    meter: metrics.getMeter('authward'),
  },
})
```

### Spans

| Span                           | Attributes                                                                              |
| ------------------------------ | --------------------------------------------------------------------------------------- |
| `authward POST /sign-in/email` | `http.request.method`, `http.route`, `http.response.status_code`, `authward.error_code` |
| `authward db.findOne user`     | `db.operation.name`, `db.collection.name`, `authward.adapter`                           |

Database spans are on whenever a tracer is set. Turn them off with
`telemetry.traceDatabase: false`. Spans never hold user ids, emails, tokens, query values
or conditions. A span is marked as an error for a 5xx answer or a failed database call.

### Metrics

| Metric                      | Type             | Attributes                                |
| --------------------------- | ---------------- | ----------------------------------------- |
| `authward.requests`         | counter          | `method`, `route`, `status`, `error_code` |
| `authward.request.duration` | histogram, in ms | `method`, `route`, `status`, `error_code` |
| `authward.sign_ins`         | counter          | `result`, `method`, `reason`              |

- `result` is `succeeded`, `failed`, `blocked` or `challenged`.
- `method` is how the user signed in, such as `email-password`, `passkey` or `google`.
- `reason` is set only when there is more to say: the error code of a failed provider or passkey
  sign-in, such as `TOKEN_EXCHANGE_FAILED`, or why a plugin blocked or challenged it. A wrong password
  has no `reason`.

Requests to a path that doesn't exist are not counted. Every attribute has a small set of values, so
the metrics stay cheap to store.

### Dashboards

Three panels cover most needs:

- **Sign-in success rate:** `authward.sign_ins` with `result="succeeded"` divided by all
  `authward.sign_ins`. A sudden drop often means a broken provider or a bad deploy.
- **Failures by method:** `authward.sign_ins` with `result="failed"`, split by `method` and `reason`.
  A jump in `email-password` often means credential stuffing: someone trying passwords leaked from
  other sites. A jump in one provider often means a wrong or expired client secret.
- **Latency:** the 95th percentile of `authward.request.duration`, split by `route`.
  Password routes are slower by design, because hashing is meant to be expensive.

Alert on a burst of `authward.requests` with `status="429"`, which means rate limits are
being hit.

## Health checks

| Endpoint     | Use it for | Answer                                                                       |
| ------------ | ---------- | ---------------------------------------------------------------------------- |
| `GET /ok`    | liveness   | `{ ok: true }`, touching nothing                                             |
| `GET /ready` | readiness  | `200 { status: 'ready', checks }` or `503 { status: 'unavailable', checks }` |

`/ready` reads at most one row from the database, and secondary storage when you set it,
each with a 3 second limit. `checks` names each dependency as `ok` or `failed`. The reason
for a failure goes to the server log, never to the response. Both endpoints live under your
`basePath`, such as `/api/auth/ready`, and both count toward rate limits.

## Security

- **Automatic secret and PII redaction.** Passwords, tokens, cookies, API keys, signatures and
  bearer credentials are replaced with `[REDACTED]` and emails are masked before reaching any log
  sink, including custom `logger.log` functions.
- **Log-forging protection.** Control characters and line breaks are escaped in log text, and
  incoming `x-request-id` values must match 1–128 safe characters (`[A-Za-z0-9._:-]`) or are
  replaced with a freshly generated id.
- **Zero-PII telemetry.** OpenTelemetry spans and metrics never record user ids, emails, tokens or
  query values, and keep attribute cardinality bounded to prevent metric explosion.
- **Safe health checks.** `GET /ready` enforces a 3-second timeout per dependency and returns only
  `ok` or `failed` without leaking connection strings or database error messages.

## Related pages

- [Audit log](audit-log.md): persistent, tamper-evident user and admin event history
- [Operating Authward](../guides/operating-authward.md): production alerts and launch checklist
- [Devtools panel](devtools.md): inspecting live session state and events in development
- [Deployment and reverse proxies](../guides/deployment-and-proxies.md): configuring ALB and proxy health checks
