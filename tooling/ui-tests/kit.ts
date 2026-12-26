/** An answer of the fake server. */
export type Reply =
  | { data: unknown; error: null }
  | { data: null; error: { code: string; status: number; message: string; retryAfter?: number } }

/** The fake auth client every kit's tests use. */
export interface FakeClient {
  requests: readonly { path: string; body?: unknown }[]
  reply(path: string, result: Reply): void
}

/** What a kit gives the shared tests: how to mount a screen and use it like a person. */
export interface Kit<C extends FakeClient> {
  fakeClient(): C
  flush(): Promise<void>
  click(el: Element | null | undefined): Promise<void>
  type(el: Element | null, value: string): Promise<void>
  submit(container: HTMLElement): Promise<void>
  /**
   * Mounts a screen in the provider. `events` are named without `on`, such as `signedIn`:
   * each kit turns them into its own kind of event. `AuthPage` brings its own provider, so
   * there `settings` are its props.
   */
  mount(
    screen: string,
    options: {
      client: C
      props?: Record<string, unknown>
      settings?: Record<string, unknown>
      events?: Record<string, (() => void) | undefined>
    },
  ): Promise<{ root: HTMLElement; unmount: () => void }>
}

export const ok = (data: unknown): Reply => ({ data, error: null })
export const fail = (code: string, status = 400): Reply => ({
  data: null,
  error: { code, status, message: 'raw server text' },
})

/** The control whose label reads `text`, found the way assistive tech finds it. */
export function field(root: HTMLElement, text: string): HTMLInputElement | null {
  const label = [...root.querySelectorAll('label')].find((item) => item.textContent === text)
  const id = label?.getAttribute('for')
  return id ? (root.querySelector(`[id="${id}"]`) as HTMLInputElement | null) : null
}

/** The button whose text reads `text`. */
export const press = (root: HTMLElement, text: string): HTMLButtonElement | undefined =>
  [...root.querySelectorAll('button')].find((item) => item.textContent?.trim() === text)

/** The heading of the card that shows. */
export const title = (root: HTMLElement): string =>
  root.querySelector('h2')?.textContent?.trim() ?? ''
