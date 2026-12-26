import { Directive, InjectionToken, inject, type Signal } from '@angular/core'
import type { AuthUIValue, UiElement } from '@authward/ui-core'

/** Carries the provider's value to every screen inside it. */
export const AUTH_UI: InjectionToken<Signal<AuthUIValue>> = new InjectionToken<Signal<AuthUIValue>>(
  'authward-ui',
)

/**
 * Reads the provider. Call it while a component is being created; the signal it returns
 * always gives the current value. Throws a clear error when a screen is outside the provider.
 */
export function injectAuthUI(): Signal<AuthUIValue> {
  const value = inject(AUTH_UI, { optional: true })
  if (!value) throw new Error('Authward screens must be inside <ag-auth-ui-provider>.')
  return value
}

/** What every screen's template needs: the provider's value, wording and class names. */
@Directive()
export abstract class Screen {
  protected readonly ui: Signal<AuthUIValue> = injectAuthUI()

  protected t(key: string, values?: Readonly<Record<string, string | number>>): string {
    return this.ui().t(key, values)
  }

  protected cx(element: UiElement): string {
    return this.ui().cx(element)
  }
}

let lastId = 0

/** A page-unique id for tying labels, hints and errors to their inputs. */
export function nextId(): string {
  lastId += 1
  return `ag-${lastId}`
}
