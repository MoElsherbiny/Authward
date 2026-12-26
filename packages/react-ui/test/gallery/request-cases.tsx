import {
  Consent,
  DeviceApproval,
  Logout,
  PhoneOtp,
  SetPassword,
  SignIn,
  Sso,
  TwoFactor,
} from '../../src'
import { ok } from './data'
import type { GalleryCase } from './types'

const challenge = { method: 'totp', methods: ['totp', 'email-otp', 'backup-code'] }

/** Every way to sign in, and the pages that answer requests from other programs. */
export const requestCases: GalleryCase[] = [
  {
    id: 'sign-in-options',
    title: 'Sign in with every method',
    group: 'Sign in',
    code: '<AuthUIProvider client={client} features={await fetchFeatures(client)}><SignIn /></AuthUIProvider>',
    settings: {
      features: {
        providers: [
          { id: 'google', label: 'Google' },
          { id: 'github', label: 'GitHub' },
        ],
        passkey: true,
        magicLink: true,
        emailCode: true,
        phoneCode: true,
        sso: ['sso'],
      },
      passkey: { signIn: async () => ok({}) },
    },
    node: <SignIn />,
  },
  {
    id: 'two-factor-step',
    title: 'Two-step sign-in',
    group: 'Sign in',
    code: '<TwoFactor challenge={route.challenge} onSignedIn={() => router.push("/")} />',
    node: <TwoFactor challenge={challenge} />,
  },
  {
    id: 'phone-code',
    title: 'Phone code',
    group: 'Sign in',
    code: '<PhoneOtp onSignedIn={() => router.push("/")} />',
    node: <PhoneOtp />,
  },
  {
    id: 'sso',
    title: 'Single sign-on',
    group: 'Sign in',
    code: '<Sso />',
    node: <Sso />,
  },
  {
    id: 'consent',
    title: 'App consent',
    group: 'Sign in',
    code: '<Consent consentRequest={searchParams.get("consent_request")} />',
    seed: (c) =>
      c.reply(
        '/oidc/consent',
        ok({
          clientName: 'Notes',
          verified: true,
          scopes: ['openid', 'email', 'notes:read'],
          redirectKind: 'web',
          redirectOrigin: 'https://notes.example.org',
        }),
      ),
    node: <Consent consentRequest="req_example" />,
  },
  {
    id: 'logout',
    title: 'Sign-out request',
    group: 'Sign in',
    code: '<Logout logoutRequest={searchParams.get("logout_request")} homeURL="/" />',
    seed: (c) => c.reply('/oidc/logout/confirm', ok({ clientName: 'Notes' })),
    node: <Logout logoutRequest="out_example" homeURL="/" />,
  },
  {
    id: 'device',
    title: 'Device sign-in',
    group: 'Sign in',
    code: '<DeviceApproval userCode={searchParams.get("user_code")} />',
    node: <DeviceApproval userCode="WDJB-MJHT" />,
  },
  {
    id: 'set-password',
    title: 'Set a password',
    group: 'Account',
    code: '<SetPassword />',
    node: <SetPassword />,
  },
]
