import type { StandardSchemaV1 } from '@authward/core'
import { z } from 'zod'

/** Body for routes that confirm the user with their password. */
export interface PasswordBody {
  /** Needed unless the session is still fresh (`session.freshAge`, 10 minutes by default). */
  readonly password?: string | undefined
}

/** Body for `POST /two-factor/enable`. */
export interface EnableBody extends PasswordBody {
  /**
   * Which method to set up. Defaults to the plugin's `method` option. `sms` needs a phone
   * number verified by the phone number plugin.
   */
  readonly method?: 'totp' | 'email-otp' | 'sms' | undefined
}

/** Body for `POST /two-factor/confirm`. */
export interface ConfirmBody {
  readonly code: string
}

/** Body for `POST /two-factor/verify`. */
export interface VerifyBody {
  readonly code: string
  /** Leave it out to let the server tell by the code's shape. */
  readonly method?: 'totp' | 'email-otp' | 'sms' | 'backup-code' | undefined
  /** Remember this device, when the trusted devices plugin is on. */
  readonly trustDevice?: boolean | undefined
}

/** Body for `POST /two-factor/step-up/send-code`. */
export interface StepUpSendBody {
  readonly method: 'email-otp' | 'sms'
}

/** Body for `POST /two-factor/step-up`. */
export interface StepUpBody {
  readonly code: string
  /** Leave it out to let the server tell by the code's shape. */
  readonly method?: 'totp' | 'email-otp' | 'sms' | 'backup-code' | undefined
}

const password = z.string().min(1).max(1024).optional()
const anyMethod = z.enum(['totp', 'email-otp', 'sms', 'backup-code']).optional()
const code = z.string().trim().min(1).max(32)

export const passwordBody: StandardSchemaV1<PasswordBody> = z.object({ password })

export const enableBody: StandardSchemaV1<EnableBody> = z.object({
  password,
  method: z.enum(['totp', 'email-otp', 'sms']).optional(),
})

export const confirmBody: StandardSchemaV1<ConfirmBody> = z.object({ code })

export const verifyBody: StandardSchemaV1<VerifyBody> = z.object({
  code,
  method: anyMethod,
  trustDevice: z.boolean().optional(),
})

export const stepUpSendBody: StandardSchemaV1<StepUpSendBody> = z.object({
  method: z.enum(['email-otp', 'sms']),
})

export const stepUpBody: StandardSchemaV1<StepUpBody> = z.object({ code, method: anyMethod })
