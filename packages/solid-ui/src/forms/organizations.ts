import { createOrganizationFlow, organizationsFlow } from '@authward/ui-core'
import h from '@solidjs/h'
import { createMemo, type Element as SolidElement, untrack } from 'solid-js'
import { keyed, useAuthUI } from '../context'
import { listItem, listStatusLine } from '../list-parts'
import { Messages } from '../messages'
import { avatar } from '../org-parts'
import { Button, Card, Field, Form } from '../primitives'
import { useFlowState, useListState } from '../use-flow'

/** Settings for {@link OrganizationSwitcher}. */
export interface OrganizationSwitcherProps {
  /** The session's open organization, or `null` for the personal account. */
  readonly activeOrganizationId?: string | null | undefined
  /** Show "Personal account" as a choice. On by default. */
  readonly allowPersonal?: boolean | undefined
  /** Runs after a switch, such as a router refresh. */
  readonly onSwitch?: ((organizationId: string | null) => void) | undefined
}

function OrganizationSwitcherScreen(props: OrganizationSwitcherProps): SolidElement {
  const ui = useAuthUI()
  const flow = organizationsFlow(untrack(ui).client, {
    activeOrganizationId: props.activeOrganizationId,
  })
  const state = useListState(flow)
  const t = (key: string): string => ui().t(key)
  const open = (id: string | null): void => {
    void flow.setActive(id).then((done) => done && props.onSwitch?.(id))
  }
  const rows = (): unknown[] => {
    const current = state()
    const locked = current.pending !== null
    const personalActive = flow.activeId() === null
    const badge = (): unknown => h('span', { class: 'ag-badge' }, t('labels.current'))
    const openButton = (id: string | null, pendingKey: string, active: boolean): unknown =>
      h(
        Button,
        {
          type: 'button',
          variant: 'secondary',
          busy: current.pending === pendingKey,
          disabled: locked || active,
          onClick: (_event: unknown) => open(id),
        },
        () => t('actions.open'),
      )
    return [
      props.allowPersonal === false
        ? null
        : listItem(ui, t('labels.personalAccount'), personalActive ? badge() : null, [
            openButton(null, '-', personalActive),
          ]),
      ...current.items.map((item) =>
        listItem(
          ui,
          h('span', { class: 'ag-row' }, [
            avatar({ name: item.name, image: item.logo }),
            item.name,
          ]),
          item.active ? badge() : item.slug,
          [openButton(item.id, item.id, item.active)],
        ),
      ),
    ]
  }
  return h(Card, { title: () => t('titles.organizations'), step: 'organizations' }, () =>
    h('div', { class: () => ui().cx('form') }, [
      listStatusLine(ui, state),
      h('ul', { class: 'ag-list' }, rows),
    ]),
  ) as unknown as SolidElement
}

/** Lists the user's organizations and opens one. The server checks membership on every switch. */
export const OrganizationSwitcher: (props: OrganizationSwitcherProps) => SolidElement = keyed(
  OrganizationSwitcherScreen,
  (props) => [props.activeOrganizationId],
)

/** Settings for {@link CreateOrganization}. */
export interface CreateOrganizationProps {
  /** Keep the open organization instead of opening the new one. */
  readonly keepCurrentActive?: boolean | undefined
  /** Runs once the organization exists. */
  readonly onCreated?: ((organization: { id: string; slug: string }) => void) | undefined
}

function CreateOrganizationScreen(props: CreateOrganizationProps): SolidElement {
  const ui = useAuthUI()
  const flow = createOrganizationFlow(untrack(ui).client, {
    keepCurrentActive: props.keepCurrentActive,
  })
  const state = useFlowState(flow)
  const done = createMemo(() => state().step === 'done')
  const t = (key: string): string => ui().t(key)
  const submit = (): void => {
    void flow.submit().then((ok) => {
      const data = flow.get().data
      if (ok && data) props.onCreated?.(data)
    })
  }
  const form = (): unknown =>
    h(Form, { onSubmit: (_event: unknown) => submit() }, [
      h(Messages, { error: () => state().error, notice: null }),
      h(Field, {
        label: () => t('labels.organizationName'),
        name: 'organization-name',
        autoComplete: 'organization',
        maxLength: 255,
        value: () => state().values.name,
        error: () => state().fieldErrors.name,
        onChange: (value: string) => flow.setField('name', value),
      }),
      h(Field, {
        label: () => t('labels.slug'),
        name: 'organization-slug',
        maxLength: 48,
        hint: () => t('hints.slug'),
        value: () => state().values.slug,
        error: () => state().fieldErrors.slug,
        onChange: (value: string) => flow.setField('slug', value),
      }),
      h(Button, { busy: () => state().status === 'submitting' }, () =>
        t('actions.createOrganization'),
      ),
    ])
  return h(
    Card,
    { title: () => t('titles.createOrganization'), step: () => (done() ? 'done' : 'form') },
    () =>
      done()
        ? h('div', { class: () => ui().cx('form') }, [
            h(Messages, { error: null, notice: () => state().notice }),
            h(
              Button,
              { type: 'button', variant: 'secondary', onClick: (_event: unknown) => flow.reset() },
              () => t('actions.createOrganization'),
            ),
          ])
        : form(),
  ) as unknown as SolidElement
}

/** Creates an organization. The address fills itself from the name until edited. */
export const CreateOrganization: (props: CreateOrganizationProps) => SolidElement = keyed(
  CreateOrganizationScreen,
  (props) => [props.keepCurrentActive],
)
