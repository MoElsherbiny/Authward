import type { ClientResult, FetchRequest } from '@authward/client'
import type { UiClient } from '@authward/ui-core'
import { act, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { AuthUIProvider, type AuthUIProviderProps } from '../src'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

export interface Rendered {
  readonly container: HTMLElement
  readonly rerender: (screen: ReactNode) => Promise<void>
  readonly dispose: () => void
}

/** Renders a screen inside the provider, through react-native-web. */
export async function render(
  screen: ReactNode,
  provider: Omit<AuthUIProviderProps, 'children'>,
): Promise<Rendered> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const rerender = (next: ReactNode): Promise<void> =>
    act(async () => {
      root.render(<AuthUIProvider {...provider}>{next}</AuthUIProvider>)
    })
  await rerender(screen)
  return { container, rerender, dispose: () => act(() => root.unmount()) }
}

/** Lets pending promises settle and React apply its updates. */
export async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

/** Types into an input the way react-native-web listens for it. */
export async function type(input: Element | null | undefined, value: string): Promise<void> {
  if (!(input instanceof HTMLInputElement)) throw new TypeError('not an input')
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

/** Presses a Pressable or any element. */
export async function press(element: Element | null | undefined): Promise<void> {
  if (!(element instanceof HTMLElement)) throw new TypeError('not an element')
  await act(async () => {
    element.click()
  })
  await flush()
}

/** The input with this accessible name. */
export function byLabel(container: HTMLElement, text: string): HTMLInputElement | null {
  return container.querySelector(`input[aria-label="${text}"]`)
}

/** The button whose text reads `text`. */
export function button(container: HTMLElement, text: string): HTMLElement | undefined {
  return [...container.querySelectorAll<HTMLElement>('[role="button"]')].find(
    (item) => item.textContent === text,
  )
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

/** Presses the option labeled `text` in the radio group named `group`. */
export async function choose(container: HTMLElement, group: string, text: string): Promise<void> {
  const radios = container.querySelectorAll<HTMLElement>(
    `[role="radiogroup"][aria-label="${group}"] [role="radio"]`,
  )
  await press([...radios].find((item) => item.textContent === text))
}
