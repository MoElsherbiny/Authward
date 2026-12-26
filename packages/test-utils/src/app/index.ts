/**
 * @authward/test-utils/app: helpers to test an app that uses Authward: a ready auth instance,
 * users, signed-in headers and cookies, an email inbox and a fast password hasher.
 * @packageDocumentation
 */
export { type CapturedEmail, createInbox, type Inbox } from './inbox'
export { plainTextHasher } from './plain-text-hasher'
export { createTestAuth, type TestAuth, type TestAuthOptions } from './test-auth'
export {
  type BrowserCookie,
  type NewUser,
  type SignedIn,
  type TestHelpers,
  testHelpers,
} from './test-helpers'
