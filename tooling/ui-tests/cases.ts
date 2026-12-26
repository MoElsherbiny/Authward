import { type FakeClient, fail, type Kit, ok } from './kit'

/** One state of one screen, reached the same way in every kit. */
export interface Case {
  readonly name: string
  readonly screen: string
  readonly props?: Record<string, unknown>
  readonly settings?: Record<string, unknown>
  readonly replies?: readonly (readonly [string, ReturnType<typeof ok>])[]
  /** What a person does before the state shows. No wording here: it runs in Arabic too. */
  readonly steps?: <C extends FakeClient>(kit: Kit<C>, root: HTMLElement) => Promise<void>
}

const ALL = {
  providers: [
    { id: 'github', label: 'GitHub', icon: '/github.svg' },
    { id: 'google', label: 'Google' },
  ],
  username: true,
  magicLink: true,
  emailCode: true,
  phoneCode: true,
  passkey: true,
  sso: ['sso'],
  trustDeviceDays: 7,
}
const passkey = {
  signIn: async () => fail('PASSKEY_PROMPT_FAILED', 0),
  register: async () => ok({}),
}
const challenge = { method: 'totp', methods: ['totp', 'email-otp', 'backup-code'] }
const CONSENT = {
  clientName: 'Notes',
  verified: false,
  clientHost: 'notes.example',
  scopes: ['openid', 'notes:read'],
  resource: 'https://api.example.com',
  redirectKind: 'app',
  redirectOrigin: 'com.example.app:',
}
const DEVICE = {
  clientName: 'Acme CLI',
  requestedAt: '2026-12-24T10:00:00.000Z',
  ipAddress: '203.0.113.7',
  userAgent: 'acme-cli/2.1',
}
const MEMBER = {
  id: 'm1',
  userId: 'u2',
  role: 'billing',
  user: { name: 'Sam', email: 'sam@example.com', image: null },
}

const fill = (selector: string, value: string): NonNullable<Case['steps']> => {
  return async (kit, root) => {
    await kit.type(root.querySelector(selector), value)
    await kit.submit(root)
    await kit.flush()
  }
}

/** Every new screen and state. Existing screens have their own lists in each kit. */
export const CASES: readonly Case[] = [
  { name: 'SignIn with everything on', screen: 'SignIn', settings: { features: ALL, passkey } },
  {
    name: 'SignIn without passwords',
    screen: 'SignIn',
    settings: { features: { ...ALL, password: false } },
  },
  {
    name: 'SignIn that needs a verified email',
    screen: 'SignIn',
    props: { email: 'ada@example.com' },
    replies: [['/sign-in/email', fail('EMAIL_NOT_VERIFIED', 403)]],
    steps: fill('input[name="password"]', 'pw'),
  },
  { name: 'SignUp with everything on', screen: 'SignUp', settings: { features: ALL } },
  { name: 'TwoFactor', screen: 'TwoFactor', props: { challenge } },
  {
    name: 'TwoFactor with a passkey',
    screen: 'TwoFactor',
    props: { challenge: { method: 'passkey', methods: ['passkey', 'backup-code'] } },
    settings: { passkey },
  },
  { name: 'PhoneOtp', screen: 'PhoneOtp' },
  {
    name: 'PhoneOtp with a code on its way',
    screen: 'PhoneOtp',
    steps: fill('input[name="phone"]', '+201001234567'),
  },
  { name: 'Sso', screen: 'Sso' },
  { name: 'SetPassword', screen: 'SetPassword' },
  {
    name: 'Consent',
    screen: 'Consent',
    props: { consentRequest: 'req_1' },
    replies: [['/oidc/consent', ok(CONSENT)]],
  },
  { name: 'Consent that is over', screen: 'Consent', props: { consentRequest: null } },
  {
    name: 'Logout',
    screen: 'Logout',
    props: { logoutRequest: 'out_1', homeURL: '/app' },
    replies: [['/oidc/logout/confirm', ok({ clientName: 'Notes', redirectOrigin: null })]],
  },
  { name: 'DeviceApproval', screen: 'DeviceApproval', props: { userCode: 'WDJBMJHT' } },
  {
    name: 'DeviceApproval under review',
    screen: 'DeviceApproval',
    props: { userCode: 'WDJBMJHT' },
    replies: [['/device', ok(DEVICE)]],
    steps: async (kit, root) => {
      await kit.submit(root)
      await kit.flush()
    },
  },
  {
    name: 'AcceptInvitation signed out',
    screen: 'AcceptInvitation',
    props: { invitationId: 'inv_1' },
    replies: [['/organization/get-invitation', fail('UNAUTHORIZED', 401)]],
  },
  {
    name: 'AcceptInvitation with no answer',
    screen: 'AcceptInvitation',
    props: { invitationId: 'inv_1' },
    replies: [['/organization/get-invitation', fail('NETWORK_ERROR', 0)]],
  },
  {
    name: 'OrganizationMembers with a custom role',
    screen: 'OrganizationMembers',
    replies: [['/organization/list-members', ok({ items: [MEMBER], total: 1 })]],
  },
  {
    name: 'SignIn with a logo and class names',
    screen: 'SignIn',
    settings: {
      appearance: {
        logo: { src: '/logo.svg', alt: 'Acme' },
        elements: { card: 'card', button: 'btn', input: 'input', label: 'label', title: 'title' },
      },
      theme: { accent: '#7c3aed', dark: { accent: 'url(x)' } },
    },
  },
  {
    name: 'ApiKeys waiting for a second factor',
    screen: 'ApiKeys',
    replies: [
      ['/api-key/list', ok({ apiKeys: [] })],
      ['/api-key/create', fail('STEP_UP_REQUIRED', 403)],
    ],
    steps: fill('form input', 'CI'),
  },
  {
    name: 'ApiKeys waiting for the password',
    screen: 'ApiKeys',
    replies: [
      ['/api-key/list', ok({ apiKeys: [] })],
      ['/api-key/create', fail('SESSION_NOT_FRESH', 403)],
    ],
    steps: fill('form input', 'CI'),
  },
]

/** The provider settings every case shares. */
export const SETTINGS = {
  links: { signIn: '/in', signUp: '/up', forgotPassword: '/forgot', verifyEmail: '/verify' },
}

/** Brings a kit to a case's state. */
export async function show<C extends FakeClient>(
  kit: Kit<C>,
  item: Case,
  settings: Record<string, unknown>,
): Promise<{ root: HTMLElement; unmount: () => void }> {
  const client = kit.fakeClient()
  for (const [path, reply] of item.replies ?? []) client.reply(path, reply)
  const mounted = await kit.mount(item.screen, {
    client,
    props: item.props ?? {},
    settings: { ...SETTINGS, ...item.settings, ...settings },
  })
  await kit.flush()
  await item.steps?.(kit, mounted.root)
  return mounted
}
