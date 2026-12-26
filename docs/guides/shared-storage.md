# Shared storage with Redis

One server can keep sessions in the database and rate limits in memory. With several servers, or on
a serverless host, counters in memory are not shared, so put them in the database or in Redis.

`redisStorage` from `@authward/core/redis` works with Redis, Valkey and Upstash, through any client.
You pass a function that sends one command. This example uses the `redis` package:

```ts
import { createAuth } from '@authward/core'
import { redisStorage } from '@authward/core/redis'
import { createClient } from 'redis'

const client = createClient({ url: process.env.REDIS_URL })
await client.connect()

export const auth = createAuth({
  // ...
  secondaryStorage: redisStorage({ send: (command) => client.sendCommand(command) }),
  rateLimit: { storage: 'secondary-storage' },
})
```

With ioredis: `redisStorage({ send: ([name, ...args]) => client.call(name, ...args) })`.

| Option   | Default  | What it does                                                |
| -------- | -------- | ----------------------------------------------------------- |
| `send`   | required | Sends one command and returns the answer                    |
| `prefix` | none     | Put before every key, for a Redis you share with other apps |

To check it, sign in and look for new keys in Redis.

## What changes

- **Sessions** move to Redis. Set `session: { storeSessionInDatabase: true }` to keep them in the
  database as well, so they survive a Redis flush.
- **Rate limits and lockouts** count in one atomic step.
- **Eviction:** use the `noeviction` policy, or a Redis of its own. An evicted session signs a user
  out, and an evicted counter forgets failed sign-ins.
- **Your own store:** implement `SecondaryStorage` and run `runSecondaryStorageSuite` from
  `@authward/test-utils` against it.

See [secondary storage](../api/sessions.md#secondary-storage) for how sessions are kept there.
