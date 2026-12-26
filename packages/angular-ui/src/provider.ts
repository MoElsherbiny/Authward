import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  effect,
  inject,
  type OnInit,
  Renderer2,
  type Signal,
} from '@angular/core'
import {
  type AuthUIValue,
  authUIValue,
  authwardStyles,
  droppedThemeValues,
  themeStyle,
} from '@authward/ui-core'
import { AUTH_UI } from './context'
import { StepUpPrompt } from './forms/step-up'
import { CONTENTS } from './host'
import { ProviderAddresses } from './settings'

/**
 * Gives every Authward screen inside it the client, wording, links and theme, and adds the
 * built-in stylesheet unless `unstyled` is set.
 */
@Component({
  selector: 'ag-auth-ui-provider',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [StepUpPrompt],
  providers: [{ provide: AUTH_UI, useFactory: () => inject(AuthUIProvider).value }],
  template: `<div class="ag-root" [attr.dir]="value().locale.dir" [attr.lang]="value().locale.code" [attr.data-theme]="colorScheme() ?? 'system'" [attr.data-theme-dropped]="dropped()" [style]="themeVars()"><ng-content /><ag-step-up-prompt /></div>`,
})
export class AuthUIProvider extends ProviderAddresses implements OnInit {
  /** What the screens read. */
  readonly value: Signal<AuthUIValue> = computed(() =>
    authUIValue({
      ...this.settings(),
      links: this.links(),
      callbackURL: this.callbackURL(),
      errorCallbackURL: this.errorCallbackURL(),
    }),
  )

  /** The theme as CSS variables. Set through Angular's style binding, which CSP allows. */
  protected readonly themeVars: Signal<Record<string, string> | null> = computed(() => {
    const vars = themeStyle(this.theme())
    return Object.keys(vars).length > 0 ? vars : null
  })

  /** Theme values that are not safe CSS, named in the markup so a mistake is easy to find. */
  protected readonly dropped: Signal<string | null> = computed(
    () => droppedThemeValues(this.theme()).join(' ') || null,
  )

  private readonly syncStyle: () => void

  constructor() {
    super()
    // Angular drops `<style>` tags from templates, so the stylesheet is added here.
    const renderer = inject(Renderer2)
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement
    const style = renderer.createElement('style') as HTMLStyleElement
    renderer.appendChild(style, renderer.createText(authwardStyles))
    this.syncStyle = () => {
      const nonce = this.nonce()
      if (nonce) renderer.setAttribute(style, 'nonce', nonce)
      else renderer.removeAttribute(style, 'nonce')
      if (this.unstyled()) {
        if (style.parentNode === host) renderer.removeChild(host, style)
      } else if (style.parentNode !== host) {
        renderer.insertBefore(host, style, host.firstChild)
      }
    }
    effect(this.syncStyle)
  }

  /** Applies the initial stylesheet during init so SSR output includes it without effects. */
  ngOnInit(): void {
    this.syncStyle()
  }
}
