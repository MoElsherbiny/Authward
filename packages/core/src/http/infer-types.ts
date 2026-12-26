import type { AdditionalField } from '../domain/customise-schema'
import type { Session, User } from '../domain/models'
import type { SignUpBody } from '../endpoints/email-password/schemas'
import type { UpdateUserBody } from '../endpoints/user/update-user'
import type { AuthOptions } from '../options/types'
import type { PublicSession, PublicUser } from '../session/session-data'
import type { StandardSchemaV1 } from '../validation/standard-schema'
import type { Endpoint, HttpMethod, InputSchema } from './endpoint'

type Empty = Record<never, never>
type Simplify<T> = { [K in keyof T]: T[K] }

/** Turns `A | B` into `A & B`. */
export type UnionToIntersection<U> = (U extends unknown ? (value: U) => void : never) extends (
  value: infer I,
) => void
  ? I
  : never

interface FieldValues {
  string: string
  number: number
  boolean: boolean
  date: Date
  // JSON can hold anything, so the app narrows it.
  json: unknown
}

type Value<F> = F extends { readonly type: infer T extends keyof FieldValues }
  ? FieldValues[T]
  : unknown

// `required` may be a plain boolean when options are declared apart from `createAuth`.
type CanBeNull<F> = F extends { readonly required: infer R }
  ? false extends R
    ? true
    : false
  : false

/** The values of extra fields as the API returns them, without `returned: false` ones. */
type OutputFields<F> = {
  -readonly [K in keyof F as F[K] extends { readonly returned: false } ? never : K]:
    | Value<F[K]>
    | (CanBeNull<F[K]> extends true ? null : never)
}

type InputValue<F> = F extends { readonly type: 'date' } ? Date | string | number : Value<F>

type OptionalKeys<F> = {
  [K in keyof F]: 'defaultValue' extends keyof F[K] ? K : CanBeNull<F[K]> extends true ? K : never
}[keyof F]

type AcceptedFields<F> = {
  [K in keyof F as F[K] extends { readonly input: false } ? never : K]: F[K]
}

/** The values sign-up takes for extra fields. Fields with a default or `required: false` are optional. */
type InputFields<F> = {
  readonly [K in Exclude<keyof F, OptionalKeys<F>>]: InputValue<F[K]>
} & {
  readonly [K in OptionalKeys<F>]?: InputValue<F[K]> | null | undefined
}

type ExtraFields<O, M extends 'user' | 'session'> = O extends {
  readonly [K in M]: { readonly additionalFields: infer F extends Record<string, AdditionalField> }
}
  ? F
  : Empty

type FieldsOf<P> = P extends { readonly $Fields?: infer F } ? Exclude<F, undefined> : Empty

type PluginPart<P, K extends string> =
  FieldsOf<P> extends { readonly [Part in K]: infer V } ? V : Empty

// Each plugin's part is boxed so that a union of plugins becomes an intersection of parts.
type PluginFieldsOf<O, K extends string> = O extends { readonly plugins: readonly (infer P)[] }
  ? UnionToIntersection<P extends unknown ? { box: PluginPart<P, K> } : never> extends {
      box: infer R
    }
    ? R
    : Empty
  : Empty

// Options known only as `AuthOptions` could hold any field, so the record stays open.
type OpenWhenUnknown<O> = AuthOptions extends O ? Record<string, unknown> : Empty

/**
 * The user as `auth.api` and the client return it for these options: the core fields, fields
 * plugins add, and `user.additionalFields`.
 */
export type InferUser<O> = Simplify<
  User & PluginFieldsOf<O, 'user'> & OutputFields<ExtraFields<O, 'user'>> & OpenWhenUnknown<O>
>

/** The session for these options, with plugin fields and `session.additionalFields`. */
export type InferSession<O> = Simplify<
  Omit<Session, 'tokenHash'> &
    PluginFieldsOf<O, 'session'> &
    OutputFields<ExtraFields<O, 'session'>> &
    OpenWhenUnknown<O>
>

/** What `getSession` returns for these options when somebody is signed in. */
export interface InferSessionData<O> {
  readonly session: InferSession<O>
  readonly user: InferUser<O>
}

/** The extra fields sign-up accepts for these options. */
export type InferSignUpFields<O> = InputFields<AcceptedFields<ExtraFields<O, 'user'>>> &
  PluginFieldsOf<O, 'input'> &
  OpenWhenUnknown<O>

type Unchanged = string | number | boolean | bigint | symbol | null | undefined | Date | Response

// Endpoints are declared once with open records. This swaps those records for the inferred ones.
type RefineResult<T, O> = unknown extends T
  ? T
  : T extends Unchanged | ((...args: never) => unknown)
    ? T
    : T extends (infer Item)[]
      ? RefineResult<Item, O>[]
      : string extends keyof T
        ? T extends PublicUser
          ? InferUser<O>
          : T extends PublicSession
            ? InferSession<O>
            : T
        : { [K in keyof T]: RefineResult<T[K], O> }

type RefineBody<P, B, O> = P extends '/sign-up/email'
  ? StandardSchemaV1<Simplify<SignUpBody & InferSignUpFields<O>>>
  : P extends '/update-user'
    ? StandardSchemaV1<Simplify<UpdateUserBody & Partial<InferSignUpFields<O>>>>
    : B

/** An endpoint with the user, session and body types these options give it. */
export type RefineEndpoint<E, O> =
  E extends Endpoint<
    infer P,
    infer M extends HttpMethod,
    infer B extends InputSchema,
    infer Q extends InputSchema,
    infer R,
    infer S extends boolean
  >
    ? Endpoint<P, M, Extract<RefineBody<P, B, O>, InputSchema>, Q, RefineResult<R, O>, S>
    : never
