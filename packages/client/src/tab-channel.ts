const CHANGED = 'session-changed'

/** Tells an app's other tabs that the session changed. */
export interface TabChannel {
  /** Starts listening to other tabs. */
  open(): void
  /** Tells every other tab. */
  post(): void
  /** Stops for good. */
  close(): void
}

/**
 * A `BroadcastChannel` that opens only when it is first needed: an open one keeps a Node.js
 * process alive, so importing a module that makes a client must not open it.
 */
export function createTabChannel(name: string, onChange: () => void): TabChannel {
  let channel: BroadcastChannel | undefined
  let closed = false
  const open = (): BroadcastChannel | undefined => {
    if (channel || closed || typeof BroadcastChannel !== 'function') return channel
    channel = new BroadcastChannel(name)
    channel.addEventListener('message', (event: MessageEvent) => {
      if (event.data === CHANGED) onChange()
    })
    // Node.js only: don't let the channel hold the process open.
    ;(channel as { unref?: () => void }).unref?.()
    return channel
  }
  return {
    open: () => void open(),
    post: () => open()?.postMessage(CHANGED),
    close() {
      closed = true
      channel?.close()
      channel = undefined
    },
  }
}
