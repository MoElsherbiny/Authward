import {
  type CustomDecorator,
  createParamDecorator,
  type ExecutionContext,
  SetMetadata,
} from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { sourceOf } from './context'

const PUBLIC = 'authward:public'
const reflector = new Reflector()

/**
 * Opens a route or a controller to signed-out visitors when `SessionGuard` covers the app. The
 * session is still read, so `@CurrentUser()` gives the user, or `null`.
 */
export const Public = (): CustomDecorator => SetMetadata(PUBLIC, true)

/** True when the handler or its class is marked with {@link Public}. */
export function isPublic(context: ExecutionContext): boolean {
  const targets = [context.getHandler(), context.getClass()]
  return reflector.getAllAndOverride<boolean | undefined>(PUBLIC, targets) === true
}

function read(part: 'user' | 'session') {
  return (field: string | undefined, context: ExecutionContext): unknown => {
    const value = sourceOf(context).carrier?.[part] ?? null
    return field && value ? (value as Record<string, unknown>)[field] : value
  }
}

type FieldDecorator = (field?: string) => ParameterDecorator

/**
 * The signed-in user in a guarded handler, or one of their fields. `null` when signed out.
 * @example
 * me(@CurrentUser() user: typeof auth.$Infer.User, @CurrentUser('email') email: string) {}
 */
export const CurrentUser: FieldDecorator = createParamDecorator(read('user'))

/** The session in a guarded handler, or one of its fields. `null` when signed out. */
export const CurrentSession: FieldDecorator = createParamDecorator(read('session'))
