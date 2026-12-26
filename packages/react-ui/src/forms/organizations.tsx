import { createOrganizationFlow, organizationsFlow } from '@authward/ui-core'
import type { ReactNode } from 'react'
import { useAuthUI } from '../context'
import { ListItem, ListStatusLine } from '../list-parts'
import { Avatar } from '../org-parts'
import { Button, Card, Field, Form, Messages } from '../primitives'
import { useFlowInstance, useFlowState, useListState } from '../use-flow'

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
export function OrganizationSwitcher(props: OrganizationSwitcherProps): ReactNode {
  const { client, t, cx } = useAuthUI()
  const flow = useFlowInstance(
    () => organizationsFlow(client, { activeOrganizationId: props.activeOrganizationId }),
    props.activeOrganizationId,
  )
  const state = useListState(flow)
  const locked = state.pending !== null
  const open = (id: string | null): void => {
    void flow.setActive(id).then((done) => done && props.onSwitch?.(id))
  }
  const personalActive = flow.activeId() === null
  const badge = <span className="ag-badge">{t('labels.current')}</span>
  return (
    <Card title={t('titles.organizations')} step="organizations">
      <div className={cx('form')}>
        <ListStatusLine state={state} />
        <ul className="ag-list">
          {props.allowPersonal === false ? null : (
            <ListItem title={t('labels.personalAccount')} detail={personalActive ? badge : null}>
              <Button
                type="button"
                variant="secondary"
                busy={state.pending === '-'}
                disabled={locked || personalActive}
                onClick={() => open(null)}
              >
                {t('actions.open')}
              </Button>
            </ListItem>
          )}
          {state.items.map((item) => (
            <ListItem
              key={item.id}
              title={
                <span className="ag-row">
                  <Avatar name={item.name} image={item.logo} />
                  {item.name}
                </span>
              }
              detail={item.active ? badge : item.slug}
            >
              <Button
                type="button"
                variant="secondary"
                busy={state.pending === item.id}
                disabled={locked || item.active}
                onClick={() => open(item.id)}
              >
                {t('actions.open')}
              </Button>
            </ListItem>
          ))}
        </ul>
      </div>
    </Card>
  )
}

/** Settings for {@link CreateOrganization}. */
export interface CreateOrganizationProps {
  /** Keep the open organization instead of opening the new one. */
  readonly keepCurrentActive?: boolean | undefined
  /** Runs once the organization exists. */
  readonly onCreated?: ((organization: { id: string; slug: string }) => void) | undefined
}

/** Creates an organization. The address fills itself from the name until edited. */
export function CreateOrganization(props: CreateOrganizationProps): ReactNode {
  const { client, t, cx } = useAuthUI()
  const flow = useFlowInstance(
    () => createOrganizationFlow(client, { keepCurrentActive: props.keepCurrentActive }),
    props.keepCurrentActive,
  )
  const state = useFlowState(flow)
  const submit = (): void => {
    void flow.submit().then((done) => {
      const data = flow.get().data
      if (done && data) props.onCreated?.(data)
    })
  }
  if (state.step === 'done') {
    return (
      <Card title={t('titles.createOrganization')} step="done">
        <div className={cx('form')}>
          <Messages error={null} notice={state.notice} />
          <Button type="button" variant="secondary" onClick={() => flow.reset()}>
            {t('actions.createOrganization')}
          </Button>
        </div>
      </Card>
    )
  }
  return (
    <Card title={t('titles.createOrganization')} step="form">
      <Form onSubmit={submit}>
        <Messages error={state.error} notice={null} />
        <Field
          label={t('labels.organizationName')}
          name="organization-name"
          autoComplete="organization"
          maxLength={255}
          value={state.values.name}
          error={state.fieldErrors.name}
          onChange={(value) => flow.setField('name', value)}
        />
        <Field
          label={t('labels.slug')}
          name="organization-slug"
          maxLength={48}
          hint={t('hints.slug')}
          value={state.values.slug}
          error={state.fieldErrors.slug}
          onChange={(value) => flow.setField('slug', value)}
        />
        <Button busy={state.status === 'submitting'}>{t('actions.createOrganization')}</Button>
      </Form>
    </Card>
  )
}
