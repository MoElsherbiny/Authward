import { createOrganizationFlow, organizationsFlow } from '@authward/ui-core'
import { type DefineSetupFnComponent, h } from 'vue'
import { defineScreen, useAuthUI } from '../context'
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

/** Lists the user's organizations and opens one. The server checks membership on every switch. */
export const OrganizationSwitcher: DefineSetupFnComponent<OrganizationSwitcherProps> =
  defineScreen<OrganizationSwitcherProps>(
    (props) => {
      const ui = useAuthUI()
      const flow = organizationsFlow(ui.value.client, {
        activeOrganizationId: props.activeOrganizationId,
      })
      const state = useListState(flow)
      const open = (id: string | null): void => {
        void flow.setActive(id).then((done) => done && props.onSwitch?.(id))
      }
      return () => {
        const { t } = ui.value
        const current = state.value
        const locked = current.pending !== null
        const personalActive = flow.activeId() === null
        const badge = () => h('span', { class: 'ag-badge' }, t('labels.current'))
        const openButton = (id: string | null, pendingKey: string, active: boolean) =>
          h(
            Button,
            {
              type: 'button',
              variant: 'secondary',
              busy: current.pending === pendingKey,
              disabled: locked || active,
              onClick: () => open(id),
            },
            () => t('actions.open'),
          )
        return h(Card, { title: t('titles.organizations'), step: 'organizations' }, () =>
          h('div', { class: ui.value.cx('form') }, [
            ...listStatusLine(ui.value, current),
            h('ul', { class: 'ag-list' }, [
              props.allowPersonal === false
                ? null
                : listItem(
                    ui.value,
                    '-',
                    t('labels.personalAccount'),
                    personalActive ? badge() : null,
                    [openButton(null, '-', personalActive)],
                  ),
              ...current.items.map((item) =>
                listItem(
                  ui.value,
                  item.id,
                  h('span', { class: 'ag-row' }, [
                    avatar({ name: item.name, image: item.logo }),
                    item.name,
                  ]),
                  item.active ? badge() : item.slug,
                  [openButton(item.id, item.id, item.active)],
                ),
              ),
            ]),
          ]),
        )
      }
    },
    {
      name: 'OrganizationSwitcher',
      props: ['activeOrganizationId', 'allowPersonal', 'onSwitch'],
      settings: (props) => [props.activeOrganizationId],
    },
  )

/** Settings for {@link CreateOrganization}. */
export interface CreateOrganizationProps {
  /** Keep the open organization instead of opening the new one. */
  readonly keepCurrentActive?: boolean | undefined
  /** Runs once the organization exists. */
  readonly onCreated?: ((organization: { id: string; slug: string }) => void) | undefined
}

/** Creates an organization. The address fills itself from the name until edited. */
export const CreateOrganization: DefineSetupFnComponent<CreateOrganizationProps> =
  defineScreen<CreateOrganizationProps>(
    (props) => {
      const ui = useAuthUI()
      const flow = createOrganizationFlow(ui.value.client, {
        keepCurrentActive: props.keepCurrentActive,
      })
      const state = useFlowState(flow)
      const submit = (): void => {
        void flow.submit().then((done) => {
          const data = flow.get().data
          if (done && data) props.onCreated?.(data)
        })
      }
      return () => {
        const { t } = ui.value
        const current = state.value
        if (current.step === 'done') {
          return h(Card, { title: t('titles.createOrganization'), step: 'done' }, () =>
            h('div', { class: ui.value.cx('form') }, [
              h(Messages, { error: null, notice: current.notice }),
              h(Button, { type: 'button', variant: 'secondary', onClick: () => flow.reset() }, () =>
                t('actions.createOrganization'),
              ),
            ]),
          )
        }
        return h(Card, { title: t('titles.createOrganization'), step: 'form' }, () =>
          h(Form, { onSubmit: submit }, () => [
            h(Messages, { error: current.error, notice: null }),
            h(Field, {
              label: t('labels.organizationName'),
              name: 'organization-name',
              autoComplete: 'organization',
              maxLength: 255,
              value: current.values.name,
              error: current.fieldErrors.name,
              onChange: (value: string) => flow.setField('name', value),
            }),
            h(Field, {
              label: t('labels.slug'),
              name: 'organization-slug',
              maxLength: 48,
              hint: t('hints.slug'),
              value: current.values.slug,
              error: current.fieldErrors.slug,
              onChange: (value: string) => flow.setField('slug', value),
            }),
            h(Button, { busy: current.status === 'submitting' }, () =>
              t('actions.createOrganization'),
            ),
          ]),
        )
      }
    },
    {
      name: 'CreateOrganization',
      props: ['keepCurrentActive', 'onCreated'],
      settings: (props) => [props.keepCurrentActive],
    },
  )
