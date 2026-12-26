import { accountMenuFlow } from '@authward/ui-core'
import {
  type DefineSetupFnComponent,
  defineComponent,
  h,
  onScopeDispose,
  ref,
  useId,
  watch,
} from 'vue'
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
  /** Runs after sign-out, such as a redirect to the sign-in page. In templates: `@sign-out`. */
  readonly onSignOut?: (() => void) | undefined
}

/**
 * An avatar button that opens a small account menu: who is signed in, a link to settings
 * and sign out. Escape closes it and gives focus back to the button; pressing elsewhere closes it too.
 */
export const UserButton: DefineSetupFnComponent<UserButtonProps> = defineComponent(
  (props: UserButtonProps) => {
    const ui = useAuthUI()
    const flow = accountMenuFlow(ui.value.client)
    const state = useFlowState(flow)
    const open = ref(false)
    const root = ref<HTMLElement | null>(null)
    const trigger = ref<HTMLButtonElement | null>(null)
    const menuId = useId()
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      open.value = false
      trigger.value?.focus()
    }
    // Pressing or tabbing anywhere else closes the menu, and focus stays where it went.
    const onOutside = (event: Event): void => {
      if (!root.value?.contains(event.target as Node)) open.value = false
    }
    const stop = (): void => {
      if (typeof document === 'undefined') return
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onOutside)
      document.removeEventListener('focusin', onOutside)
    }
    watch(open, (now) => {
      stop()
      if (!now) return
      document.addEventListener('keydown', onKey)
      document.addEventListener('pointerdown', onOutside)
      document.addEventListener('focusin', onOutside)
    })
    onScopeDispose(stop)
    const signOut = async (): Promise<void> => {
      if (await flow.signOut()) props.onSignOut?.()
    }
    return () => {
      const { t } = ui.value
      const { user } = props
      const name = user.name?.trim() || user.email
      return h('div', { class: 'ag-user', ref: root }, [
        h(
          'button',
          {
            ref: trigger,
            type: 'button',
            class: 'ag-user-trigger',
            'aria-expanded': open.value,
            'aria-controls': open.value ? menuId : undefined,
            'aria-label': t('actions.accountMenu', { name }),
            onClick: () => {
              open.value = !open.value
            },
          },
          [avatar(user)],
        ),
        open.value
          ? h('div', { class: `${ui.value.cx('card')} ag-user-menu`, id: menuId }, [
              h('p', { class: ui.value.cx('label') }, name),
              h('p', { class: ui.value.cx('hint') }, t('labels.signedInAs', { email: user.email })),
              h(Messages, { error: state.value.error, notice: null }),
              h(NavLink, { href: props.settingsURL, label: t('actions.manageAccount') }),
              h(
                Button,
                {
                  type: 'button',
                  variant: 'secondary',
                  busy: state.value.status === 'submitting',
                  onClick: () => void signOut(),
                },
                () => t('actions.signOut'),
              ),
            ])
          : null,
      ])
    }
  },
  { name: 'UserButton', props: ['user', 'settingsURL', 'onSignOut'] },
)
