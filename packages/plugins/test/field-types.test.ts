import { createAuth } from '@authward/core'
import { memoryAdapter } from '@authward/memory'
import { expectTypeOf, it } from 'vitest'
import {
  admin,
  anonymous,
  captcha,
  haveIBeenPwned,
  organization,
  phoneNumber,
  privacy,
  riskChecks,
  twoFactor,
  username,
} from '../src'
import { pluginAuth } from './fixtures/harness'

const make = () =>
  pluginAuth([
    admin(),
    twoFactor(),
    anonymous(),
    phoneNumber({ sendOTP: async () => undefined } as never),
    privacy(),
    organization(),
  ]).auth
type User = ReturnType<typeof make>['$Infer']['User']
type Session = ReturnType<typeof make>['$Infer']['Session']

it('types the fields each plugin adds to the user and the session', () => {
  expectTypeOf<User['role']>().toEqualTypeOf<string | null>()
  expectTypeOf<User['banExpires']>().toEqualTypeOf<Date | null>()
  expectTypeOf<User['twoFactorEnabled']>().toEqualTypeOf<boolean | null>()
  expectTypeOf<User['isAnonymous']>().toEqualTypeOf<boolean | null>()
  expectTypeOf<User['phoneNumber']>().toEqualTypeOf<string | null>()
  expectTypeOf<User['lastActiveAt']>().toEqualTypeOf<Date | null>()
  expectTypeOf<Session['impersonatedBy']>().toEqualTypeOf<string | undefined>()
  expectTypeOf<Session['activeOrganizationId']>().toEqualTypeOf<string | null | undefined>()
  expectTypeOf<User>().not.toHaveProperty('rolle')
})

it('keeps every endpoint name next to plugins that add none, or an open list', () => {
  const build = () =>
    createAuth({
      database: memoryAdapter(),
      emailAndPassword: { enabled: true },
      plugins: [
        riskChecks(),
        haveIBeenPwned(),
        captcha({ provider: 'hcaptcha', secretKey: 's' }),
        username(),
        privacy(),
      ],
    })
  type Api = ReturnType<typeof build>['api']
  type SignUp = NonNullable<Parameters<Api['signUpEmail']>[0]>['body']

  expectTypeOf<Api>().toHaveProperty('signInEmail')
  expectTypeOf<Api>().toHaveProperty('signInUsername')
  expectTypeOf<Api>().not.toHaveProperty('noSuchEndpoint')
  expectTypeOf<SignUp['consent']>().toEqualTypeOf<readonly string[] | undefined>()
})
