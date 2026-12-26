import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  effect,
  type InputSignal,
  input,
  type OutputEmitterRef,
  output,
  type Signal,
  signal,
  viewChild,
  type WritableSignal,
} from '@angular/core'
import { type AccountMenuFlow, accountMenuFlow, initials, safeLogo } from '@authward/ui-core'
import { Messages, NavLink } from '../bits'
import { Button } from '../button'
import { nextId, Screen } from '../context'
import { CONTENTS } from '../host'
import { flowState } from '../use-flow'

/** Who is signed in, as `UserButton` needs it. */
export interface UserButtonUser {
  readonly name?: string | null | undefined
  readonly email: string
  readonly image?: string | null | undefined
}

/**
 * An avatar button that opens a small account panel: who is signed in, a link to settings
 * and sign out. Escape closes it and gives focus back to the button; pressing elsewhere closes it too.
 */
@Component({
  selector: 'ag-user-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Button, Messages, NavLink],
  template: `<div #root class="ag-user"><button #trigger type="button" class="ag-user-trigger" [attr.aria-expanded]="open() ? 'true' : 'false'" [attr.aria-controls]="open() ? menuId : null" [attr.aria-label]="ui().t('actions.accountMenu', { name: name() })" (click)="open.set(!open())">@if (src(); as src) {<img class="ag-avatar" [attr.src]="src" alt="" referrerpolicy="no-referrer" />} @else {<span class="ag-avatar" aria-hidden="true">{{ letters() }}</span>}</button>@if (open()) {<div [attr.class]="cx('card') + ' ag-user-menu'" [id]="menuId"><p [attr.class]="cx('label')">{{ name() }}</p><p [attr.class]="cx('hint')">{{ ui().t('labels.signedInAs', { email: user().email }) }}</p><ag-messages [error]="state().error" [notice]="null" /><ag-nav-link [href]="settingsURL()" [label]="ui().t('actions.manageAccount')" /><button agButton type="button" [variant]="'secondary'" [busy]="state().status === 'submitting'" (click)="signOut()">{{ ui().t('actions.signOut') }}</button></div>}</div>`,
})
export class UserButton extends Screen {
  readonly user: InputSignal<UserButtonUser> = input.required<UserButtonUser>()
  /** The account settings page. Only same-site paths and https links are kept. */
  readonly settingsURL: InputSignal<string | undefined> = input<string | undefined>()
  /** Fires after sign-out, such as to go to the sign-in page. */
  readonly signedOut: OutputEmitterRef<void> = output<void>()
  protected readonly menuId: string = nextId()
  protected readonly open: WritableSignal<boolean> = signal(false)
  protected readonly flow: AccountMenuFlow = accountMenuFlow(this.ui().client)
  protected readonly state: Signal<ReturnType<AccountMenuFlow['get']>> = flowState(this.flow)
  private readonly trigger: Signal<ElementRef<HTMLButtonElement> | undefined> =
    viewChild<ElementRef<HTMLButtonElement>>('trigger')

  private readonly root: Signal<ElementRef<HTMLElement> | undefined> =
    viewChild<ElementRef<HTMLElement>>('root')

  constructor() {
    super()
    effect((onCleanup) => {
      if (!this.open()) return
      const onKey = (event: KeyboardEvent): void => {
        if (event.key !== 'Escape') return
        this.open.set(false)
        this.trigger()?.nativeElement.focus()
      }
      // Pressing or tabbing anywhere else closes the menu, and focus stays where it went.
      const onOutside = (event: Event): void => {
        if (!this.root()?.nativeElement.contains(event.target as Node)) this.open.set(false)
      }
      document.addEventListener('keydown', onKey)
      document.addEventListener('pointerdown', onOutside)
      document.addEventListener('focusin', onOutside)
      onCleanup(() => {
        document.removeEventListener('keydown', onKey)
        document.removeEventListener('pointerdown', onOutside)
        document.removeEventListener('focusin', onOutside)
      })
    })
  }

  protected name(): string {
    return this.user().name?.trim() || this.user().email
  }

  protected src(): string | undefined {
    return safeLogo(this.user().image) ?? undefined
  }

  protected letters(): string {
    return initials(this.user().name, this.user().email)
  }

  protected async signOut(): Promise<void> {
    if (await this.flow.signOut()) this.signedOut.emit()
  }
}
