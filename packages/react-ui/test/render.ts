import type { ClientResult, FetchRequest } from '@authward/client'
import type { UiClient } from '@authward/ui-core'
import type { ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from './react-act'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

export interface Rendered {
  readonly container: HTMLElement
  readonly root: Root
}

export async function render(node: ReactNode): Promise<Rendered> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(node)
  })
  return { container, root }
}

export async function type(input: Element | null, value: string): Promise<void> {
  if (!(input instanceof HTMLInputElement)) throw new TypeError('not an input')
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

export async function click(element: Element | null | undefined): Promise<void> {
  if (!(element instanceof HTMLElement)) throw new TypeError('not an element')
  await act(async () => {
    element.click()
  })
}

export async function submit(container: HTMLElement): Promise<void> {
  const form = container.querySelector('form')
  if (!form) throw new TypeError('no form')
  await act(async () => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
}

/** The input whose label reads `text`, found the way assistive tech finds it. */
export function byLabel(container: HTMLElement, text: string): HTMLInputElement | null {
  const label = [...container.querySelectorAll('label')].find((item) => item.textContent === text)
  const id = label?.getAttribute('for')
  return id ? (container.querySelector(`[id="${id}"]`) as HTMLInputElement | null) : null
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

/** The button whose text reads `text`. */
export function button(container: HTMLElement, text: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll('button')].find((item) => item.textContent === text)
}

/** Lets pending promises and effects settle. */
export async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

/** Picks an option in a native select. */
export async function choose(select: Element | null, value: string): Promise<void> {
  if (!(select instanceof HTMLSelectElement)) throw new TypeError('not a select')
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set
    setter?.call(select, value)
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
}
