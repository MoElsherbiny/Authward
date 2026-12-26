import { fetchList, post, sessionChanged, type UiClient } from '../client'
import { baseOf, createEngine } from '../flow'
import { createList, type ListBase, listBaseOf } from '../list'
import type { FlowBase } from '../types'
import { name, type Rule } from '../validate'

/** An organization as the switcher shows it. */
export interface OrganizationItem {
  readonly id: string
  readonly name: string
  readonly slug: string
  readonly logo: string | null
  /** Whether it is the session's open organization. */
  readonly active: boolean
}

/** Lists the user's organizations and switches the open one. */
export interface OrganizationsFlow extends ListBase<OrganizationItem> {
  /** The open organization's id, or `null` for the personal account. Known before the list loads. */
  readonly activeId: () => string | null
  /** Opens an organization, or the personal account with `null`. */
  readonly setActive: (id: string | null) => Promise<boolean>
}

interface RawOrganization {
  readonly id: string
  readonly name: string
  readonly slug: string
  readonly logo?: string | null
}

const ID = /^[\w-]{1,128}$/

/** Creates the organization switcher flow. Pass the session's open organization id. */
export function organizationsFlow(
  client: UiClient,
  options: { readonly activeOrganizationId?: string | null | undefined } = {},
): OrganizationsFlow {
  let active = options.activeOrganizationId ?? null
  const engine = createList<OrganizationItem>(async () => {
    const result = await fetchList<RawOrganization>(client, '/organization/list')
    if (result.error) return result
    const items = result.data.map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      logo: safeLogo(row.logo),
      active: row.id === active,
    }))
    return { data: items, error: null }
  })
  const setActive = async (id: string | null): Promise<boolean> => {
    if (id !== null && !ID.test(id)) {
      engine.fail('fields.invalid')
      return false
    }
    const done = await engine.act(
      id ?? '-',
      async () => {
        const result = await post(client, '/organization/set-active', { organizationId: id })
        if (!result.error) {
          active = id
          await sessionChanged(client)
        }
        return result
      },
      {},
    )
    return done
  }
  return { ...listBaseOf(engine), activeId: () => active, setActive }
}

/** Keeps only `https` logo links, so a stored `javascript:` or tracking `http:` link never renders. */
export function safeLogo(value: string | null | undefined): string | null {
  if (!value || value.length > 2048) return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null
  } catch {
    return null
  }
}

/** Turns a name into a slug: lower case letters, digits and single dashes. */
export function toSlug(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/, '')
}

/** A slug rule: 2 to 48 lower case letters, digits and single dashes. */
export const slug: Rule = (value) =>
  /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length >= 2 && value.length <= 48
    ? null
    : 'fields.invalidSlug'

/** The fields of the create-organization flow. */
export type CreateOrganizationField = 'name' | 'slug'

/** What a created organization leaves in the flow's data. */
export interface CreatedOrganization {
  readonly id: string
  readonly slug: string
}

/** Creates an organization. The slug follows the name until someone edits it. */
export interface CreateOrganizationFlow
  extends FlowBase<CreateOrganizationField, 'form' | 'done', CreatedOrganization> {
  readonly submit: () => Promise<boolean>
}

/** Creates the create-organization flow. */
export function createOrganizationFlow(
  client: UiClient,
  options: { readonly keepCurrentActive?: boolean | undefined } = {},
): CreateOrganizationFlow {
  const engine = createEngine<CreateOrganizationField, 'form' | 'done', CreatedOrganization>(
    'form',
    { name: '', slug: '' },
  )
  let slugEdited = false
  const setField = (field: CreateOrganizationField, value: string): void => {
    if (field === 'slug') {
      slugEdited = value !== ''
      engine.setField('slug', value.toLowerCase())
      return
    }
    engine.setField('name', value)
    if (!slugEdited) engine.setField('slug', toSlug(value))
  }
  const submit = (): Promise<boolean> =>
    engine.run({ rules: { name: [name], slug: [slug] } }, async () => {
      const { values } = engine.get()
      const result = await post<{ id: string; slug: string }>(client, '/organization/create', {
        name: values.name.trim(),
        slug: values.slug,
        ...(options.keepCurrentActive ? { keepCurrentActive: true } : {}),
      })
      if (result.error) return { error: result.error }
      if (!options.keepCurrentActive) await sessionChanged(client)
      const data = result.data ? { id: result.data.id, slug: result.data.slug } : null
      return { step: 'done', notice: 'notices.organizationCreated', data }
    })
  const reset = (): void => {
    slugEdited = false
    engine.reset()
  }
  return { ...baseOf(engine), setField, reset, submit }
}
