import {
  AuthwardError,
  createEndpoint,
  type Endpoint,
  emitEvent,
  findUserById,
  type StandardSchemaV1,
} from '@authward/core'
import { z } from 'zod'
import { eraseUserData, type UserRow } from './erase'
import { exportUserData } from './export'
import { runRetention } from './retention'
import type {
  EraseMode,
  EraseResult,
  ResolvedPrivacy,
  RetentionResult,
  UserDataExport,
} from './types'

/** Body for `auth.api.exportUserData`. */
export interface ExportUserBody {
  readonly userId: string
  /** The user id of who asked for this, for the audit log. */
  readonly actorId?: string | undefined
}

/** Body for `auth.api.eraseUser`. */
export interface EraseUserBody {
  readonly userId: string
  /** Default `delete`. */
  readonly mode?: EraseMode | undefined
  /** The user id of who asked for this, for the audit log. */
  readonly actorId?: string | undefined
}

/** Body for `auth.api.runPrivacyRetention`. */
export interface RetentionBody {
  readonly dryRun?: boolean | undefined
}

const userId = z.string().min(1).max(255)
const exportBody: StandardSchemaV1<ExportUserBody> = z.object({
  userId,
  actorId: userId.optional(),
})
const eraseBody: StandardSchemaV1<EraseUserBody> = z.object({
  userId,
  actorId: userId.optional(),
  mode: z.enum(['delete', 'anonymize']).optional(),
})
const retentionBody: StandardSchemaV1<RetentionBody> = z.object({
  dryRun: z.boolean().optional(),
})

/** The endpoints only your server calls, through `auth.api`. */
export type PrivacyServerEndpoints = {
  readonly exportUserData: Endpoint<
    '/privacy/export-user',
    'POST',
    typeof exportBody,
    undefined,
    UserDataExport,
    true
  >
  readonly eraseUser: Endpoint<
    '/privacy/erase-user',
    'POST',
    typeof eraseBody,
    undefined,
    EraseResult,
    true
  >
  readonly runPrivacyRetention: Endpoint<
    '/privacy/retention',
    'POST',
    typeof retentionBody,
    undefined,
    RetentionResult,
    true
  >
}

const notFound = () =>
  new AuthwardError('USER_NOT_FOUND', { status: 404, message: 'No such user.' })

/** Builds the server-only endpoints. */
export function privacyServerEndpoints(settings: ResolvedPrivacy): PrivacyServerEndpoints {
  return {
    /** `auth.api.exportUserData`: everything stored about a user, for an access request. */
    exportUserData: createEndpoint(
      '/privacy/export-user',
      { method: 'POST', body: exportBody, serverOnly: true },
      async (ctx): Promise<UserDataExport> => {
        const { userId: id, actorId = null } = ctx.body
        const data = await exportUserData(ctx.context, settings, id)
        if (!data) throw notFound()
        const detail = { by: 'server' }
        await emitEvent(ctx, { type: 'user.data-exported', userId: id, actorId, detail })
        return data
      },
    ),
    /** `auth.api.eraseUser`: removes a user for an erasure request. */
    eraseUser: createEndpoint(
      '/privacy/erase-user',
      { method: 'POST', body: eraseBody, serverOnly: true },
      async (ctx): Promise<EraseResult> => {
        const { userId: id, mode = 'delete', actorId } = ctx.body
        const user = await findUserById(ctx.context.store, id)
        if (!user) throw notFound()
        return eraseUserData(ctx, settings, user as UserRow, mode, { actorId })
      },
    ),
    /** `auth.api.runPrivacyRetention`: deletes what is past its time. Run it daily. */
    runPrivacyRetention: createEndpoint(
      '/privacy/retention',
      { method: 'POST', body: retentionBody, serverOnly: true },
      (ctx): Promise<RetentionResult> => runRetention(ctx, settings, ctx.body.dryRun ?? false),
    ),
  }
}
