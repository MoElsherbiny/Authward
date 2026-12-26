# Webhooks

The `webhooks` plugin sends auth events to your other services as signed HTTP requests: a new
user, a sign-in, a revoked session, a member added to an organization and every other event the
library emits. Signatures follow [Standard Webhooks](https://www.standardwebhooks.com), so
existing verifier libraries work too.

```ts
import { createAuth } from '@authward/core'
import { webhooks } from '@authward/plugins'

export const auth = createAuth({
  // ...
  plugins: [webhooks()],
})
```

After adding it, [create its tables](cli.md#generate).

Then, from your server code, add an endpoint and keep its secret:

```ts
const { secret, endpoint } = await auth.api.createWebhookEndpoint({
  body: { url: 'https://crm.example.com/hooks/auth', events: ['user.*', 'session.revoked'] },
})
// Store `secret` where the receiver can read it. It is shown only this once.
```

`events` takes exact types, prefixes such as `user.*`, or `*` for every event. The
[event list](../reference/events.md) names them all.

Every route is server only: none of them is reachable over HTTP. Put them behind your own admin
checks if you build a settings page on them.

## How a delivery works

1. An event happens. Each enabled endpoint whose `events` match gets one delivery row.
2. The request is sent in the background, so a slow or broken endpoint never slows sign-in. On
   Cloudflare Workers and other serverless hosts, set `advanced.waitUntil` so the work can finish
   after the response.
3. A `2xx` answer marks the delivery `succeeded`. Anything else, a timeout, a network error or a
   redirect, schedules a retry: after 30 seconds, 2 minutes, 10 minutes, 1 hour, 6 hours and
   24 hours by default. A refused address, an endpoint that is off or a secret that can't be read is
   not retried.
4. After the last retry the delivery is `dead`. You can list dead deliveries and replay them.
5. After 20 dead deliveries in a row the endpoint is turned off (`disabledReason: 'failing'`), and
   `webhook.endpoint-disabled` is emitted. Turn it on again with `updateWebhookEndpoint`.

Due retries, and the clean-up of old deliveries, ride along with later events, at most every ten
seconds. A busy app needs nothing else. In a quiet app a retry could wait hours for the next
event, so also run a cron job every minute or so:

```ts
// For example in a Cloudflare Workers scheduled handler, or a Vercel schedule.
let more = true
while (more) ({ more } = await auth.api.processWebhookDeliveries({ body: { limit: 50 } }))
```

Two workers can run it at the same time: each delivery is claimed before it is sent, so it goes
out once per attempt.

On a serverless host, pass its own `waitUntil`:

```ts
// Cloudflare Workers
import { waitUntil } from 'cloudflare:workers'
createAuth({ advanced: { waitUntil } })
```

```ts
// Vercel
import { waitUntil } from '@vercel/functions'
createAuth({ advanced: { waitUntil } })
```

## What your endpoint receives

```http
POST /hooks/auth HTTP/1.1
content-type: application/json
webhook-id: 2b1c6c0e-...
webhook-timestamp: 1766397600
webhook-signature: v1,K5oZfzN95Z9UVu1EsfQmfVNQhnkZ2pj9o9NDN/H/pI4=
```

```json
{
  "id": "2b1c6c0e-...",
  "type": "user.created",
  "timestamp": "2026-12-22T10:00:00.000Z",
  "data": {
    "userId": "u_123",
    "actorId": null,
    "sessionId": null,
    "organizationId": null,
    "detail": {}
  }
}
```

- `webhook-id` is the same on every retry and replay. Store the ids you handled and skip repeats.
- The client IP address and user agent are left out unless you set `includeClientInfo: true`,
  because they are personal data.
- During a secret rotation, `webhook-signature` holds two signatures separated by a space. Accept
  the request when any of them matches.

## Verify the signature

Always check the signature and the timestamp before you trust a request. Read the raw body as
text: parsing and re-serializing JSON changes the bytes.

The signature is HMAC-SHA-256, keyed with the base64-decoded part of the secret after `whsec_`,
over `webhook-id`, `.`, `webhook-timestamp`, `.` and the raw body. It is sent base64-encoded
after `v1,`. Refuse timestamps more than 5 minutes from your clock.

### Node.js and other JavaScript runtimes

```ts
import { verifyWebhook } from '@authward/plugins'

export async function POST(request: Request) {
  const body = await request.text()
  const valid = await verifyWebhook(process.env.AUTH_WEBHOOK_SECRET ?? '', {
    headers: request.headers,
    body,
  })
  if (!valid) return new Response('Invalid signature', { status: 401 })
  const event = JSON.parse(body)
  // Handle event.type here, and skip event.id if you have seen it before.
  return new Response(null, { status: 204 })
}
```

### Python

```python
import base64, hashlib, hmac, time

def verify(secret: str, headers, body: bytes, tolerance: int = 300) -> bool:
    msg_id = headers.get("webhook-id")
    timestamp = headers.get("webhook-timestamp")
    signatures = headers.get("webhook-signature", "")
    if not msg_id or not timestamp or not timestamp.isdigit():
        return False
    if abs(time.time() - int(timestamp)) > tolerance:
        return False
    key = base64.b64decode(secret.removeprefix("whsec_"))
    content = f"{msg_id}.{timestamp}.".encode() + body
    expected = base64.b64encode(hmac.new(key, content, hashlib.sha256).digest()).decode()
    return any(
        part.startswith("v1,") and hmac.compare_digest(part[3:], expected)
        for part in signatures.split(" ")
    )
```

### Go

```go
import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"
)

func Verify(secret string, header http.Header, body []byte) bool {
	id := header.Get("webhook-id")
	ts, err := strconv.ParseInt(header.Get("webhook-timestamp"), 10, 64)
	if id == "" || err != nil || math.Abs(float64(time.Now().Unix()-ts)) > 300 {
		return false
	}
	key, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(secret, "whsec_"))
	if err != nil {
		return false
	}
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte(id + "." + strconv.FormatInt(ts, 10) + "."))
	mac.Write(body)
	expected := base64.StdEncoding.EncodeToString(mac.Sum(nil))
	for _, part := range strings.Split(header.Get("webhook-signature"), " ") {
		if strings.HasPrefix(part, "v1,") && hmac.Equal([]byte(part[3:]), []byte(expected)) {
			return true
		}
	}
	return false
}
```

### PHP

```php
function verify_webhook(string $secret, array $headers, string $body, int $tolerance = 300): bool
{
    $id = $headers['webhook-id'] ?? '';
    $timestamp = $headers['webhook-timestamp'] ?? '';
    if ($id === '' || !ctype_digit($timestamp) || abs(time() - (int) $timestamp) > $tolerance) {
        return false;
    }
    $key = base64_decode(preg_replace('/^whsec_/', '', $secret), true);
    if ($key === false) {
        return false;
    }
    $expected = base64_encode(hash_hmac('sha256', "$id.$timestamp.$body", $key, true));
    foreach (explode(' ', $headers['webhook-signature'] ?? '') as $part) {
        if (str_starts_with($part, 'v1,') && hash_equals($expected, substr($part, 3))) {
            return true;
        }
    }
    return false;
}
```

## Organization endpoints

Pass `organizationId` to make an endpoint for one organization. It only gets events whose
`detail.organizationId` is that organization, such as `organization.member-added`. An endpoint
without `organizationId` belongs to the app and gets every event it subscribes to. An endpoint is
never told about changes to itself.

Every route that acts on one endpoint or delivery takes the same `organizationId`. An id from one
organization never reaches another organization's endpoints, or the app's: the answer is
`WEBHOOK_NOT_FOUND`.

## Rotate a secret

```ts
const { secret } = await auth.api.rotateWebhookSecret({ body: { id: endpoint.id } })
```

The old secret keeps signing, next to the new one, for 24 hours. Update the receiver within that
day and nothing is dropped.

## Options

| Option              | Default                 | What it does                                                          |
| ------------------- | ----------------------- | --------------------------------------------------------------------- |
| `maximumEndpoints`  | 10                      | Endpoints the app, and each organization, may have (1 to 100)         |
| `retrySchedule`     | 30 s, 2 m, 10 m, 1 h... | Seconds before each retry, up to 20 steps                             |
| `timeout`           | 10 000                  | Milliseconds to wait for an answer, from 100 to 30 000                |
| `allowedHosts`      | any public host         | Host names endpoints may use, with their subdomains                   |
| `allowLocalhost`    | `false`                 | Also allow `http://localhost` and `http://127.0.0.1`, for development |
| `includeClientInfo` | `false`                 | Send the client IP address and user agent                             |
| `disableAfter`      | 20                      | Dead deliveries in a row that turn an endpoint off, or `false`        |
| `fetch`             | the auth's `fetch`      | The fetch deliveries use, for example one behind an egress proxy      |
| `resolveHost`       | the system's DNS        | Looks up a host before each delivery, or `null` to skip the lookup    |
| `retentionDays`     | 30                      | Days to keep finished deliveries before they are deleted              |

The default `resolveHost` uses Node's own lookup. On a runtime without one, it asks
`cloudflare-dns.com` over HTTPS, through the auth's `fetch`.

## Routes

All are server only, called as `auth.api.<name>`.

| Route                      | What it does                                                     |
| -------------------------- | ---------------------------------------------------------------- |
| `createWebhookEndpoint`    | Adds an endpoint and returns its secret once                     |
| `listWebhookEndpoints`     | Lists the app's endpoints, or one organization's                 |
| `updateWebhookEndpoint`    | Changes the URL, events, description, or turns it on or off      |
| `deleteWebhookEndpoint`    | Deletes an endpoint and its deliveries                           |
| `rotateWebhookSecret`      | Makes a new secret; the old one signs too for 24 hours           |
| `listWebhookDeliveries`    | An endpoint's deliveries, newest first, optionally by status     |
| `replayWebhookDelivery`    | Sends a delivery again, with the same `webhook-id`               |
| `processWebhookDeliveries` | Sends deliveries whose retry is due and says if there are `more` |

## Audit trail

`webhook.endpoint-created`, `-updated`, `-deleted`, `-disabled`, `webhook.secret-rotated` and
`webhook.delivery-replayed` are emitted for the audit log, with the endpoint's id, organization and
host. The full URL is left out, because it can hold a secret. The routes run on your server and
can't know who asked, so pass `actorId`, the signed-in admin's user id, in the body.

## Security

- **Only public https URLs.** No IP addresses, no `localhost` or private suffixes such as
  `.internal`, no user names in the URL and only the default port. The URL is checked when it is
  saved and again before every send.
- **No redirects.** A `3xx` answer counts as a failure, so a public URL can't bounce the request
  to a private address.
- **No private addresses behind a public name.** The host is looked up before each delivery, and any
  private, loopback or cloud metadata address stops it (`blocked`). A lookup that fails is retried
  (`dns`).
- **DNS can still change in between.** A name whose record changes after the lookup (DNS rebinding)
  can slip through. When your server can reach an internal network, pass a `fetch` that goes
  through an egress proxy that blocks private ranges. With such a proxy, set `resolveHost: null`.
- **Secrets are encrypted** with your auth secret, shown once and never returned again.
- **Nothing from the answer is stored.** Only the status code and a short reason (`timeout`,
  `network`, `redirect`, `status`, `dns`, `blocked`, `disabled` or `secret`) are kept.
- **Event detail is sent as the library emits it.** It holds ids and the fields an audit log
  needs, such as the email address on a failed sign-in, never passwords or tokens.

## Errors

| Code                           | Status | When                                              |
| ------------------------------ | ------ | ------------------------------------------------- |
| `WEBHOOK_URL_NOT_ALLOWED`      | 400    | The URL is not a public https URL, or not allowed |
| `WEBHOOK_INVALID_EVENTS`       | 400    | No events, more than 50, or a badly formed one    |
| `WEBHOOK_LIMIT_REACHED`        | 400    | The app or organization has `maximumEndpoints`    |
| `WEBHOOK_NOT_FOUND`            | 404    | No such endpoint or delivery in that scope        |
| `WEBHOOK_DELIVERY_IN_PROGRESS` | 409    | The delivery to replay is being sent right now    |

## Related pages

- [Events](../reference/events.md): the event types
- [Audit log](audit-log.md): keep the same events in your own database
- [Operating Authward](../guides/operating-authward.md#scheduled-jobs): the other scheduled jobs
