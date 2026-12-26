import {
  ChangeDetectionStrategy,
  Component,
  type InputSignal,
  input,
  type OutputEmitterRef,
  output,
  type Signal,
} from '@angular/core'
import {
  DEFAULT_ROLES,
  type InvitationsFlow,
  type InviteMemberFlow,
  invitationsFlow,
  inviteMemberFlow,
  type MembersFlow,
  membersFlow,
} from '@authward/ui-core'
import { Messages } from '../bits'
import { Button } from '../button'
import { Card } from '../card'
import { Screen } from '../context'
import { Field } from '../field'
import { Form } from '../form'
import { CONTENTS } from '../host'
import {
  AvatarPicture,
  ConfirmButton,
  formatDate,
  ListStatus,
  roleLabel,
  Select,
  type SelectOption,
} from '../list-parts'
import { RolePicker } from '../role-picker'
import { flowState, keyedFlow, listState } from '../use-flow'

/** Invites someone to the organization by email, with a role. */
@Component({
  selector: 'ag-invite-member',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Button, Field, Form, Messages, Select],
  template: `<form agForm (sent)="submit()"><h3 [attr.class]="cx('label')">{{ t('titles.inviteMember') }}</h3><ag-messages [error]="state().error" [notice]="state().notice" /><ag-field [label]="t('labels.email')" type="email" inputmode="email" autocomplete="off" name="invite-email" [value]="state().values.email" [error]="state().fieldErrors.email" (valueChange)="flow().setField('email', $event)" /><ag-select [label]="t('labels.role')" [value]="state().values.role" [options]="roles()" (valueChange)="flow().setField('role', $event)" /><button agButton [busy]="state().status === 'submitting'">{{ t('actions.invite') }}</button></form>`,
})
export class InviteMember extends Screen {
  /** The organization to invite to. Defaults to the session's open one. */
  readonly organizationId: InputSignal<string | undefined> = input<string | undefined>()
  /** The roles to offer. Defaults to member, admin and owner. */
  readonly offer: InputSignal<readonly string[] | undefined> = input<
    readonly string[] | undefined
  >()
  /** Fires once the invitation is sent. */
  readonly sent: OutputEmitterRef<void> = output<void>()
  protected readonly flow: Signal<InviteMemberFlow> = keyedFlow(
    () => [this.organizationId(), this.offer()],
    () => {
      return inviteMemberFlow(this.ui().client, {
        organizationId: this.organizationId(),
        roles: this.offer(),
      })
    },
  )
  protected readonly state: Signal<ReturnType<InviteMemberFlow['get']>> = flowState(this.flow)

  protected roles(): readonly SelectOption[] {
    const t = (key: string): string => this.t(key)
    return this.flow().roles.map((role) => ({ value: role, label: roleLabel(t, role) }))
  }

  protected async submit(): Promise<void> {
    if (await this.flow().submit()) this.sent.emit()
  }
}

const MEMBER = `<li class="ag-item"><span class="ag-item-text"><span [attr.class]="cx('label')"><span class="ag-row"><ag-avatar-picture [name]="item.name" [email]="item.email" [image]="item.image" />{{ item.self ? item.name + ' (' + t('labels.you') + ')' : item.name }}</span></span>@if (item.email) {<span [attr.class]="cx('hint')">{{ item.email }}</span>}</span><span class="ag-row"><ag-role-picker [item]="item" [roles]="offered()" [locked]="locked()" [busy]="people().pending === item.id" [save]="saveRole" />@if (item.self) {<ag-confirm-button [label]="t('actions.leave')" [busy]="people().pending === 'self'" [disabled]="locked()" (confirmed)="leave()" />} @else {<ag-confirm-button [label]="t('actions.remove')" [busy]="people().pending === item.id" [disabled]="locked()" (confirmed)="members().remove(item.id)" />}</span></li>`

const INVITATION = `<li class="ag-item"><span class="ag-item-text"><span [attr.class]="cx('label')">{{ item.email }}</span><span [attr.class]="cx('hint')">{{ role(item.role) + ' · ' + expires(item.expiresAt) }}</span></span><span class="ag-row"><ag-confirm-button [label]="t('actions.cancel')" [busy]="sent().pending === item.id" [disabled]="sent().pending !== null" (confirmed)="invitations().cancel(item.id)" /></span></li>`

/**
 * Manages an organization's people: change roles, remove members, leave, invite by email
 * and cancel pending invitations. The server checks every permission; these controls only
 * save a round trip.
 */
@Component({
  selector: 'ag-organization-members',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [AvatarPicture, Card, ConfirmButton, InviteMember, ListStatus, RolePicker],
  template: `<ag-card [title]="t('titles.members')" step="members"><div [attr.class]="cx('form')"><ag-list-status [state]="people()" /><ul class="ag-list">@for (item of people().items; track item.id) {${MEMBER}}</ul>@if (canInvite() !== false) {<ag-invite-member [organizationId]="organizationId()" [offer]="roles()" (sent)="invitations().load()" />}<h3 [attr.class]="cx('label')">{{ t('titles.invitations') }}</h3><ag-list-status [state]="sent()" />@if (sent().status === 'ready' && sent().items.length === 0) {<p [attr.class]="cx('hint')">{{ t('labels.noInvitations') }}</p>}<ul class="ag-list">@for (item of sent().items; track item.id) {${INVITATION}}</ul></div></ag-card>`,
})
export class OrganizationMembers extends Screen {
  /** The organization to manage. Defaults to the session's open one. */
  readonly organizationId: InputSignal<string | undefined> = input<string | undefined>()
  /** The signed-in user's id, so their own row offers "Leave" instead of "Remove". */
  readonly currentUserId: InputSignal<string | null | undefined> = input<
    string | null | undefined
  >()
  /** The roles to offer. Defaults to member, admin and owner. */
  readonly roles: InputSignal<readonly string[] | undefined> = input<
    readonly string[] | undefined
  >()
  /** Hide the invite form, such as for people who can't invite. */
  readonly canInvite: InputSignal<boolean | undefined> = input<boolean | undefined>()
  /** Fires after the user leaves the organization. */
  readonly left: OutputEmitterRef<void> = output<void>()
  protected readonly members: Signal<MembersFlow> = keyedFlow(
    () => [this.organizationId(), this.currentUserId(), this.roles()],
    () =>
      membersFlow(this.ui().client, {
        organizationId: this.organizationId(),
        currentUserId: this.currentUserId(),
        roles: this.roles(),
      }),
  )
  protected readonly invitations: Signal<InvitationsFlow> = keyedFlow(
    () => [this.organizationId()],
    () => invitationsFlow(this.ui().client, { organizationId: this.organizationId() }),
  )
  protected readonly people: Signal<ReturnType<MembersFlow['get']>> = listState(this.members)
  protected readonly sent: Signal<ReturnType<InvitationsFlow['get']>> = listState(this.invitations)
  protected readonly saveRole: (id: string, role: string) => Promise<boolean> = (id, role) =>
    this.members().updateRole(id, role)

  protected locked(): boolean {
    return this.people().pending !== null
  }

  protected offered(): readonly string[] {
    return this.roles() ?? DEFAULT_ROLES
  }

  protected role(value: string): string {
    return roleLabel((key) => this.t(key), value)
  }

  protected expires(date: Date | null): string {
    return this.t('labels.expires', { date: formatDate(this.ui().locale.code, date) })
  }

  protected async leave(): Promise<void> {
    if (await this.members().leave()) this.left.emit()
  }
}
