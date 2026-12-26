/** A tiny observable value. Framework bindings subscribe to it. */
export interface Store<T> {
  get(): T
  set(value: T): void
  /** Calls `listener` on every change. Returns a function that stops listening. */
  subscribe(listener: (value: T) => void): () => void
}

/** Creates a {@link Store}. */
export function createStore<T>(initial: T): Store<T> {
  let value = initial
  const listeners = new Set<(value: T) => void>()
  return {
    get: () => value,
    set(next) {
      value = next
      for (const listener of [...listeners]) listener(next)
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
