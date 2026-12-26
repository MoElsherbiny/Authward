import { emitEvent } from '@authward/core'
import { type WebhooksOptions, webhooks } from '../../src/index'
import { pluginAuth } from './harness'

/** One request the fake receiver got. */
export interface Received {
  readonly url: string
  readonly headers: Headers
  readonly body: string
}

/** What the receiver answers: a status, a thrown network error, or no answer at all. */
export type Answer = number | 'throw' | 'hang'

/**
 * An app with webhooks and a fake receiver. Deliveries are kept with `advanced.waitUntil`, so `settle`
 * waits for every one that started.
 */
export function webhookAuth(options: WebhooksOptions = {}) {
  const received: Received[] = []
  const answers: Answer[] = []
  const pending: Promise<unknown>[] = []
  const receiver: typeof fetch = async (input, init) => {
    received.push({
      url: String(input),
      headers: new Headers(init?.headers),
      body: String(init?.body),
    })
    const answer = answers.shift() ?? 200
    if (answer === 'throw') throw new TypeError('connection refused')
    if (answer === 'hang') return new Promise<Response>(() => undefined)
    return new Response('{"secret":"receiver body"}', { status: answer })
  }
  const { auth, events } = pluginAuth(
    [
      webhooks({
        fetch: receiver,
        resolveHost: async () => ['93.184.215.14'],
        ...options,
      }),
    ],
    {
      advanced: {
        ipAddressHeaders: ['x-real-ip'],
        waitUntil: (work) => void pending.push(work),
      },
    },
  )

  /** Waits for every delivery started so far, including ones they start. */
  async function settle() {
    while (pending.length > 0) await Promise.all(pending.splice(0))
  }

  /** Emits an event, as an endpoint would. */
  async function emit(type: string, detail: Record<string, unknown> = {}) {
    const context = await auth.$context
    await emitEvent({ context }, { type, userId: 'user-1', detail })
  }

  /** Makes an endpoint for every event, or the ones given. */
  async function endpoint(
    extra: { events?: string[]; organizationId?: string; url?: string } = {},
  ) {
    return auth.api.createWebhookEndpoint({
      body: {
        url: extra.url ?? 'https://hooks.example.com/auth',
        events: extra.events ?? ['*'],
        ...extra,
      },
    })
  }

  /** The deliveries of an endpoint, newest first. */
  async function deliveries(endpointId: string, organizationId?: string) {
    return auth.api.listWebhookDeliveries({
      query: { endpointId, ...(organizationId ? { organizationId } : {}) },
    })
  }

  return { auth, events, received, answers, settle, emit, endpoint, deliveries }
}
