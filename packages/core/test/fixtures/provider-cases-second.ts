import {
  figma,
  huggingface,
  kakao,
  line,
  linear,
  notion,
  paypal,
  reddit,
  roblox,
  salesforce,
  spotify,
  tiktok,
  twitch,
  vercel,
  zoom,
} from '../../src/social-providers'
import type { MockUser } from './mock-provider'
import { type ProviderCase, secrets } from './provider-case'

const userInfo = (user: MockUser) => ({
  sub: user.sub,
  email: user.email,
  email_verified: user.emailVerified,
  name: user.name,
})

const LINE = 'https://api.line.me/oauth2/v2.1'
const SALESFORCE = 'https://login.salesforce.com'

/** Part of the built-in providers. */
export const CASES_B: readonly ProviderCase[] = [
  {
    id: 'figma',
    make: (id, secret) => figma(secrets(id, secret)),
    verifiesEmail: false,
    routes: {
      authorization: 'https://www.figma.com/oauth',
      token: 'https://api.figma.com/v1/oauth/token',
      json: {
        'https://api.figma.com/v1/me': (user) => ({
          id: user.sub,
          handle: user.name,
          email: user.email,
        }),
      },
    },
  },
  {
    id: 'huggingface',
    make: (id, secret) => huggingface(secrets(id, secret)),
    verifiesEmail: true,
    routes: {
      authorization: 'https://huggingface.co/oauth/authorize',
      token: 'https://huggingface.co/oauth/token',
      jwks: 'https://huggingface.co/oauth/jwks',
      issuer: 'https://huggingface.co',
      json: { 'https://huggingface.co/oauth/userinfo': userInfo },
    },
  },
  {
    id: 'kakao',
    make: (id, secret) => kakao(secrets(id, secret)),
    verifiesEmail: true,
    routes: {
      authorization: 'https://kauth.kakao.com/oauth/authorize',
      token: 'https://kauth.kakao.com/oauth/token',
      json: {
        'https://kapi.kakao.com/v2/user/me': (user) => ({
          id: Number(user.sub),
          kakao_account: {
            email: user.email,
            is_email_valid: true,
            is_email_verified: user.emailVerified,
            profile: { nickname: user.name },
          },
        }),
      },
    },
  },
  {
    id: 'line',
    make: (id, secret) => line(secrets(id, secret)),
    verifiesEmail: false,
    routes: {
      authorization: 'https://access.line.me/oauth2/v2.1/authorize',
      token: `${LINE}/token`,
      tokenExtra: () => ({ id_token: 'signed-with-the-channel-secret' }),
      json: { [`${LINE}/verify`]: userInfo },
    },
  },
  {
    id: 'linear',
    make: (id, secret) => linear(secrets(id, secret)),
    verifiesEmail: false,
    routes: {
      authorization: 'https://linear.app/oauth/authorize',
      token: 'https://api.linear.app/oauth/token',
      json: {
        'https://api.linear.app/graphql': (user) => ({
          data: { viewer: { id: user.sub, name: user.name, email: user.email } },
        }),
      },
    },
  },
  {
    id: 'notion',
    make: (id, secret) => notion(secrets(id, secret)),
    verifiesEmail: true,
    routes: {
      authorization: 'https://api.notion.com/v1/oauth/authorize',
      token: 'https://api.notion.com/v1/oauth/token',
      tokenFormat: 'json',
      tokenExtra: (user) => ({
        owner: {
          type: 'user',
          user: {
            id: user.sub,
            name: user.name,
            person: { email: user.email, email_verified: user.emailVerified },
          },
        },
      }),
    },
  },
  {
    id: 'paypal',
    make: (id, secret) => paypal(secrets(id, secret)),
    verifiesEmail: true,
    routes: {
      authorization: 'https://www.paypal.com/connect',
      token: 'https://api-m.paypal.com/v1/oauth2/token',
      json: { 'https://api-m.paypal.com/v1/identity/openidconnect/userinfo': userInfo },
    },
  },
  {
    id: 'reddit',
    make: (id, secret) => reddit(secrets(id, secret)),
    verifiesEmail: false,
    sharesEmail: false,
    routes: {
      authorization: 'https://www.reddit.com/api/v1/authorize',
      token: 'https://www.reddit.com/api/v1/access_token',
      json: { 'https://oauth.reddit.com/api/v1/me': (user) => ({ id: user.sub, name: user.name }) },
    },
  },
  {
    id: 'roblox',
    make: (id, secret) => roblox(secrets(id, secret)),
    verifiesEmail: false,
    sharesEmail: false,
    routes: {
      authorization: 'https://apis.roblox.com/oauth/v1/authorize',
      token: 'https://apis.roblox.com/oauth/v1/token',
      jwks: 'https://apis.roblox.com/oauth/v1/certs',
      issuer: 'https://apis.roblox.com/oauth/',
    },
  },
  {
    id: 'salesforce',
    make: (id, secret) => salesforce(secrets(id, secret)),
    verifiesEmail: true,
    routes: {
      authorization: `${SALESFORCE}/services/oauth2/authorize`,
      token: `${SALESFORCE}/services/oauth2/token`,
      jwks: `${SALESFORCE}/id/keys`,
      issuer: SALESFORCE,
      json: { [`${SALESFORCE}/services/oauth2/userinfo`]: userInfo },
    },
  },
  {
    id: 'spotify',
    make: (id, secret) => spotify(secrets(id, secret)),
    verifiesEmail: false,
    sharesEmail: false,
    routes: {
      authorization: 'https://accounts.spotify.com/authorize',
      token: 'https://accounts.spotify.com/api/token',
      json: {
        'https://api.spotify.com/v1/me': (user) => ({
          account_id: user.sub,
          display_name: user.name,
        }),
      },
    },
  },
  {
    id: 'tiktok',
    make: (id, secret) => tiktok(secrets(id, secret)),
    verifiesEmail: false,
    sharesEmail: false,
    routes: {
      pkce: false,
      clientIdParam: 'client_key',
      authorization: 'https://www.tiktok.com/v2/auth/authorize/',
      token: 'https://open.tiktokapis.com/v2/oauth/token/',
      json: {
        'https://open.tiktokapis.com/v2/user/info/': (user) => ({
          data: { user: { open_id: user.sub, display_name: user.name } },
        }),
      },
    },
  },
  {
    id: 'twitch',
    make: (id, secret) => twitch(secrets(id, secret)),
    verifiesEmail: true,
    routes: {
      authorization: 'https://id.twitch.tv/oauth2/authorize',
      token: 'https://id.twitch.tv/oauth2/token',
      jwks: 'https://id.twitch.tv/oauth2/keys',
      issuer: 'https://id.twitch.tv/oauth2',
    },
  },
  {
    id: 'vercel',
    make: (id, secret) => vercel(secrets(id, secret)),
    verifiesEmail: true,
    routes: {
      authorization: 'https://vercel.com/oauth/authorize',
      token: 'https://api.vercel.com/login/oauth/token',
      jwks: 'https://vercel.com/.well-known/jwks',
      issuer: 'https://vercel.com',
      json: { 'https://api.vercel.com/login/oauth/userinfo': userInfo },
    },
  },
  {
    id: 'zoom',
    make: (id, secret) => zoom(secrets(id, secret)),
    verifiesEmail: false,
    routes: {
      authorization: 'https://zoom.us/oauth/authorize',
      token: 'https://zoom.us/oauth/token',
      json: {
        'https://api.zoom.us/v2/users/me': (user) => ({
          id: user.sub,
          display_name: user.name,
          email: user.email,
        }),
      },
    },
  },
]
