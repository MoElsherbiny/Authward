import { accountMenuFlow } from '@authward/ui-core'
import h from '@solidjs/h'
import {
  createEffect,
  createSignal,
  createUniqueId,
  type Element as SolidElement,
  untrack,
} from 'solid-js'
import { useAuthUI } from '../context'
import { Messages, NavLink } from '../messages'
import { avatar } from '../org-parts'
import { Button } from '../primitives'
import { useFlowState } from '../use-flow'

/** Settings for {@link UserButton}. */
export interface UserButtonProps {
  readonly user: {
    readonly name?: string | null | undefined
    readonly email: string
    readonly image?: string | null | undefined
  }
  /** The account settings page. Only same-site paths and https links are kept. */
  readonly settingsURL?: string | undefined
  /** Runs after sign-out. Through `h`, give it an argument: `(_) => go('/sign-in')`. */
  readonly onSignOut?: ((event?: unknown) => void) | undefined
}

/**
 * An avatar button that opens a small account menu: who is signed in, a link to settings
 * and sign out. Escape closes it and gives focus back to the button; pressing elsewhere closes it too.
 */
export function UserButton(props: UserButtonProps): SolidElement {
  const ui = useAuthUI()
  const flow = accountMenuFlow(untrack(ui).client)
  const state = useFlowState(flow)
  const [open, setOpen] = createSignal(false)
  let root: HTMLElement | undefined
  let trigger: HTMLButtonElement | undefined
  const menuId = createUniqueId()
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return
    setOpen(false)
    trigger?.focus()
  }
  // Pressing or tabbing anywhere else closes the menu, and focus stays where it went.
  const onOutside = (event: Event): void => {
    if (!root?.contains(event.target as Node)) setOpen(false)
  }
  createEffect(open, (now) => {
    if (!now) return
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onOutside)
    document.addEventListener('focusin', onOutside)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onOutside)
      document.removeEventListener('focusin', onOutside)
    }
  })
  const signOut = async (): Promise<void> => {
    if (await flow.signOut()) props.onSignOut?.(undefined)
  }
  const name = (): string => props.user.name?.trim() || props.user.email
  const t = (key: string, values?: Readonly<Record<string, string>>): string => ui().t(key, values)
  return h(
    'div',
    {
      class: 'ag-user',
      ref: (el: HTMLElement) => {
        root = el
      },
    },
    h(
      'button',
      {
        ref: (el: HTMLButtonElement) => {
          trigger = el
        },
        type: 'button',
        class: 'ag-user-trigger',
        'aria-expanded': () => String(open()),
        'aria-controls': () => (open() ? menuId : undefined),
        'aria-label': () => t('actions.accountMenu', { name: name() }),
        onClick: () => setOpen((now) => !now),
      },
      () => avatar(props.user),
    ),
    () =>
      open()
        ? h('div', { class: `${ui().cx('card')} ag-user-menu`, id: menuId }, [
            h('p', { class: () => ui().cx('label') }, () => name()),
            h('p', { class: () => ui().cx('hint') }, () =>
              t('labels.signedInAs', { email: props.user.email }),
            ),
            h(Messages, { error: () => state().error, notice: null }),
            h(NavLink, { href: () => props.settingsURL, label: () => t('actions.manageAccount') }),
            h(
              Button,
              {
                type: 'button',
                variant: 'secondary',
                busy: () => state().status === 'submitting',
                onClick: (_event: unknown) => void signOut(),
              },
              () => t('actions.signOut'),
            ),
          ])
        : null,
  ) as unknown as SolidElement
}
