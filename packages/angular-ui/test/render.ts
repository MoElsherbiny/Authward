import {
  type ApplicationRef,
  type ComponentRef,
  createComponent,
  type OutputEmitterRef,
  provideZonelessChangeDetection,
  type Type,
} from '@angular/core'
import { createApplication, platformBrowser } from '@angular/platform-browser'
import type { ClientResult, FetchRequest } from '@authward/client'
import type { UiClient } from '@authward/ui-core'
import { ui } from './lib'

export interface Rendered {
  readonly container: HTMLElement
  readonly app: ApplicationRef
  readonly screen: unknown
  readonly setInput: (name: string, value: unknown) => void
  readonly dispose: () => void
}

/** Settings for `<ag-auth-ui-provider>`, as its inputs take them. */
export type ProviderInputs = { readonly client: UiClient } & Record<string, unknown>

const platformRef = platformBrowser()

/** An empty app. The platform is passed in, because Angular asks for it in server mode. */
export function startApp(): Promise<ApplicationRef> {
  const providers = [provideZonelessChangeDetection()]
  return createApplication({ providers }, { platformRef })
}

/**
 * Mounts a screen inside the provider and waits for the first render. Function props are
 * subscribed to the output of the same name; everything else is set as an input.
 */
export async function render(
  screen: Type<unknown>,
  props: Record<string, unknown>,
  provider: ProviderInputs,
): Promise<Rendered> {
  const app = await startApp()
  const container = document.createElement('div')
  document.body.append(container)
  const screenHost = document.createElement('ag-screen')
  const providerRef = createComponent(ui.AuthUIProvider, {
    environmentInjector: app.injector,
    hostElement: container.appendChild(document.createElement('ag-auth-ui-provider')),
    projectableNodes: [[screenHost]],
  })
  for (const [key, value] of Object.entries(provider)) providerRef.setInput(key, value)
  app.attachView(providerRef.hostView)
  const ref = createComponent(screen, {
    environmentInjector: app.injector,
    elementInjector: providerRef.injector,
    hostElement: screenHost,
  })
  wire(ref, props)
  app.attachView(ref.hostView)
  await flush(app)
  return {
    container,
    app,
    screen: ref.instance,
    setInput: (name, value) => ref.setInput(name, value),
    dispose: () => app.destroy(),
  }
}

function wire(ref: ComponentRef<unknown>, props: Record<string, unknown>): void {
  const instance = ref.instance as Record<string, OutputEmitterRef<unknown>>
  for (const [key, value] of Object.entries(props)) {
    if (typeof value === 'function') instance[key]?.subscribe(value as () => void)
    else ref.setInput(key, value)
  }
}

let current: ApplicationRef | undefined

/** Lets pending promises settle and Angular apply its updates. */
export async function flush(app?: ApplicationRef): Promise<void> {
  if (app) current = app
  for (let round = 0; round < 3; round++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    current?.tick()
    await current?.whenStable()
  }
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
  return [...container.querySelectorAll('button')].find((item) => item.textContent?.trim() === text)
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
