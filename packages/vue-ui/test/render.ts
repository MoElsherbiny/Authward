import type { ClientResult, FetchRequest } from '@authward/client'
import type { UiClient } from '@authward/ui-core'
import { type App, type Component, createApp, h, nextTick } from 'vue'
import { AuthUIProvider, type AuthUIProviderProps } from '../src'

export interface Rendered {
  readonly container: HTMLElement
  readonly app: App
}

/** Mounts a screen inside the provider and waits for the first render. */
export async function render(
  screen: Component,
  props: Record<string, unknown>,
  provider: AuthUIProviderProps,
): Promise<Rendered> {
  const container = document.createElement('div')
  document.body.append(container)
  const app = createApp({ render: () => h(AuthUIProvider, provider, () => h(screen, props)) })
  app.mount(container)
  await flush()
  return { container, app }
}

/** Lets pending promises settle and Vue apply its updates. */
export async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
  await nextTick()
}

export async function type(input: Element | null, value: string): Promise<void> {
  if (!(input instanceof HTMLInputElement)) throw new TypeError('not an input')
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await flush()
}

export async function click(element: Element | null | undefined): Promise<void> {
  if (!(element instanceof HTMLElement)) throw new TypeError('not an element')
  element.click()
  await flush()
}

/** Picks an option of a select, the way a person would. */
export async function choose(select: Element | null, value: string): Promise<void> {
  if (!(select instanceof HTMLSelectElement)) throw new TypeError('not a select')
  select.value = value
  select.dispatchEvent(new Event('change', { bubbles: true }))
  await flush()
}

export async function submit(container: HTMLElement): Promise<void> {
  const form = container.querySelector('form')
  if (!form) throw new TypeError('no form')
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  await flush()
}

/** The input whose label reads `text`, found the way assistive tech finds it. */
export function byLabel(container: HTMLElement, text: string): HTMLInputElement | null {
  const label = [...container.querySelectorAll('label')].find((item) => item.textContent === text)
  const id = label?.getAttribute('for')
  return id ? (container.querySelector(`[id="${id}"]`) as HTMLInputElement | null) : null
}

/** The button whose text reads `text`. */
export function button(container: HTMLElement, text: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll('button')].find((item) => item.textContent === text)
}

export interface FakeClient extends UiClient {
  readonly requests: FetchRequest[]
  readonly reply: (path: string, result: ClientResult<unknown>) => void
}

export function fakeClient(): FakeClient {
  const queues = new Map<string, ClientResult<unknown>[]>()
  const requests: FetchRequest[] = []
  const $fetch = (async (request: FetchRequest) => {
    requests.push(request)
    return queues.get(request.path)?.shift() ?? { data: {}, error: null }
  }) as UiClient['$fetch']
  return {
    $fetch,
    requests,
    reply(path, result) {
      queues.set(path, [...(queues.get(path) ?? []), result])
    },
  }
}
