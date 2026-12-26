import { accountMenuFlow } from '@authward/ui-core'
import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { useAuthUI } from '../context'
import { Avatar } from '../org-parts'
import { Button, Messages, NavLink } from '../primitives'
import { useFlowInstance, useFlowState } from '../use-flow'

/** Settings for {@link UserButton}. */
export interface UserButtonProps {
  readonly user: {
    readonly name?: string | null | undefined
    readonly email: string
    readonly image?: string | null | undefined
  }
  /** The account settings page. Only same-site paths and https links are kept. */
  readonly settingsURL?: string | undefined
  /** Runs after sign-out, such as a redirect to the sign-in page. */
  readonly onSignOut?: (() => void) | undefined
}

/**
 * An avatar button that opens a small account menu: who is signed in, a link to settings
 * and sign out. Escape closes it and gives focus back to the button; pressing elsewhere closes it too.
 */
export function UserButton(props: UserButtonProps): ReactNode {
  const { client, t, cx } = useAuthUI()
  const flow = useFlowInstance(() => accountMenuFlow(client))
  const state = useFlowState(flow)
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const menuId = useId()
  const name = props.user.name?.trim() || props.user.email
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      setOpen(false)
      trigger.current?.focus()
    }
    // Pressing or tabbing anywhere else closes the menu, and focus stays where it went.
    const onOutside = (event: Event): void => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onOutside)
    document.addEventListener('focusin', onOutside)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onOutside)
      document.removeEventListener('focusin', onOutside)
    }
  }, [open])
  return (
    <div className="ag-user" ref={root}>
      <button
        ref={trigger}
        type="button"
        className="ag-user-trigger"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={t('actions.accountMenu', { name })}
        onClick={() => setOpen((value) => !value)}
      >
        <Avatar name={props.user.name} email={props.user.email} image={props.user.image} />
      </button>
      {open ? (
        <div className={`${cx('card')} ag-user-menu`} id={menuId}>
          <p className={cx('label')}>{name}</p>
          <p className={cx('hint')}>{t('labels.signedInAs', { email: props.user.email })}</p>
          <Messages error={state.error} notice={null} />
          <NavLink href={props.settingsURL} label={t('actions.manageAccount')} />
          <Button
            type="button"
            variant="secondary"
            busy={state.status === 'submitting'}
            onClick={() => void flow.signOut().then((done) => done && props.onSignOut?.())}
          >
            {t('actions.signOut')}
          </Button>
        </div>
      ) : null}
    </div>
  )
}
