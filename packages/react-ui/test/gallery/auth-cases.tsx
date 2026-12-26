import {
  ApiKeys,
  ChangeEmail,
  ChangePassword,
  DeleteAccount,
  EmailOtp,
  ForgotPassword,
  LinkedAccounts,
  MagicLink,
  Passkeys,
  ProfileSettings,
  ResetPassword,
  Sessions,
  SignIn,
  SignUp,
  TwoFactorSetup,
  UserButton,
  VerifyEmail,
} from '../../src'
import { chrome, ok, session } from './data'
import type { GalleryCase } from './types'

export const signInCases: GalleryCase[] = [
  {
    id: 'sign-in',
    title: 'Sign in',
    group: 'Sign in',
    code: '<SignIn onSignedIn={() => router.push("/")} />',
    node: <SignIn />,
  },
  {
    id: 'sign-up',
    title: 'Sign up',
    group: 'Sign in',
    code: '<SignUp confirmPassword />',
    node: <SignUp confirmPassword />,
  },
  {
    id: 'forgot-password',
    title: 'Forgot password',
    group: 'Sign in',
    code: '<ForgotPassword resetURL="/auth/reset-password" />',
    node: <ForgotPassword resetURL="/auth/reset-password" />,
  },
  {
    id: 'reset-password',
    title: 'Reset password',
    group: 'Sign in',
    code: '<ResetPassword token={searchParams.get("token")} />',
    node: <ResetPassword token="tok_example" />,
  },
  {
    id: 'magic-link',
    title: 'Magic link',
    group: 'Sign in',
    code: '<MagicLink />',
    node: <MagicLink />,
  },
  {
    id: 'email-code',
    title: 'Email code',
    group: 'Sign in',
    code: '<EmailOtp />',
    node: <EmailOtp />,
  },
  {
    id: 'verify-email',
    title: 'Verify email',
    group: 'Sign in',
    code: '<VerifyEmail email={user.email} />',
    node: <VerifyEmail email="ada@example.com" />,
  },
]

export const accountCases: GalleryCase[] = [
  {
    id: 'user-button',
    title: 'Account menu',
    group: 'Account',
    code: '<UserButton user={user} settingsURL="/auth/account" />',
    node: (
      <UserButton
        user={{ name: 'Ada Lovelace', email: 'ada@example.com' }}
        settingsURL="/auth/account"
      />
    ),
  },
  {
    id: 'profile',
    title: 'Profile',
    group: 'Account',
    code: '<ProfileSettings user={user} />',
    node: <ProfileSettings user={{ name: 'Ada Lovelace' }} />,
  },
  {
    id: 'change-email',
    title: 'Change email',
    group: 'Account',
    code: '<ChangeEmail />',
    node: <ChangeEmail />,
  },
  {
    id: 'change-password',
    title: 'Change password',
    group: 'Account',
    code: '<ChangePassword />',
    node: <ChangePassword />,
  },
  {
    id: 'two-factor',
    title: 'Two-factor setup',
    group: 'Account',
    code: '<TwoFactorSetup enabled={user.twoFactorEnabled} renderQr={(uri) => <Qr value={uri} />} />',
    node: <TwoFactorSetup enabled={false} />,
  },
  {
    id: 'passkeys',
    title: 'Passkeys',
    group: 'Account',
    code: '<Passkeys register={(options) => addPasskey(client, options)} />',
    seed: (c) =>
      c.reply(
        '/passkey/list-user-passkeys',
        ok([{ id: 'k1', name: 'MacBook', deviceType: 'multiDevice', backedUp: true }]),
      ),
    node: <Passkeys register={async () => ok({})} />,
  },
  {
    id: 'sessions',
    title: 'Sessions',
    group: 'Account',
    code: '<Sessions currentSessionId={session.id} />',
    seed: (c) =>
      c.reply(
        '/list-sessions',
        ok([
          session('s1', chrome),
          session('s2', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Safari/604'),
        ]),
      ),
    node: <Sessions currentSessionId="s1" />,
  },
  {
    id: 'linked-accounts',
    title: 'Linked accounts',
    group: 'Account',
    code: '<LinkedAccounts providers={[{ id: "github", label: "GitHub" }]} />',
    seed: (c) =>
      c.reply(
        '/list-accounts',
        ok([{ id: 'a1', providerId: 'credential', accountId: 'u1', scopes: [] }]),
      ),
    node: <LinkedAccounts providers={[{ id: 'github', label: 'GitHub' }]} />,
  },
  {
    id: 'api-keys',
    title: 'API keys',
    group: 'Account',
    code: '<ApiKeys />',
    seed: (c) =>
      c.reply(
        '/api-key/list',
        ok({
          apiKeys: [
            {
              id: 'k1',
              name: 'Deploys',
              start: 'ag_7f',
              enabled: true,
              expiresAt: null,
              lastUsedAt: null,
            },
          ],
        }),
      ),
    node: <ApiKeys />,
  },
  {
    id: 'delete-account',
    title: 'Delete account',
    group: 'Account',
    code: '<DeleteAccount requirePassword />',
    node: <DeleteAccount requirePassword />,
  },
]
