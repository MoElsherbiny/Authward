import {
  amazon,
  apple,
  asana,
  atlassian,
  cognito,
  discord,
  dropbox,
  facebook,
  github,
  gitlab,
  google,
  linkedin,
  microsoft,
  slack,
  x,
} from '../../src/social-providers'
import type { MockUser } from './mock-provider'
import { type ProviderCase, secrets } from './provider-case'

const TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad'
const githubUser = (user: MockUser) => ({
  id: Number(user.sub),
  login: 'ada',
  name: user.name,
  avatar_url: 'https://avatars.example/ada',
})
const githubEmails = (user: MockUser) => [
  { email: 'old@example.com', primary: false, verified: true },
  { email: user.email, primary: true, verified: user.emailVerified ?? false },
]

/** An OpenID userinfo answer. */
const ATLASSIAN_ME = 'https://api.atlassian.com/me'

const COGNITO = 'https://acme.auth.us-east-1.amazoncognito.com'
const COGNITO_ISSUER = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_AbC123'

/** Part of the built-in providers. */
export const CASES_A: readonly ProviderCase[] = [
  {
    id: 'google',
    make: (id, secret) => google(secrets(id, secret)),
    verifiesEmail: true,
    routes: {
      authorization: 'https://accounts.google.com/o/oauth2/v2/auth',
      token: 'https://oauth2.googleapis.com/token',
      jwks: 'https://www.googleapis.com/oauth2/v3/certs',
      issuer: 'https://accounts.google.com',
    },
  },
  {
    id: 'github',
    make: (id, secret) => github(secrets(id, secret)),
    verifiesEmail: true,
    routes: {
      authorization: 'https://github.com/login/oauth/authorize',
      token: 'https://github.com/login/oauth/access_token',
      json: {
        'https://api.github.com/user': githubUser,
        'https://api.github.com/user/emails': githubEmails,
      },
    },
  },
  {
    id: 'apple',
    make: (id, secret) => apple(secrets(id, secret)),
    verifiesEmail: true,
    routes: {
      authorization: 'https://appleid.apple.com/auth/authorize',
      token: 'https://appleid.apple.com/auth/token',
      jwks: 'https://appleid.apple.com/auth/keys',
      issuer: 'https://appleid.apple.com',
    },
  },
  {
    id: 'microsoft',
    make: (id, secret) => microsoft(secrets(id, secret)),
    verifiesEmail: true,
    routes: {
      authorization: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
      token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
      jwks: 'https://login.microsoftonline.com/common/discovery/v2.0/keys',
      issuer: `https://login.microsoftonline.com/${TENANT}/v2.0`,
    },
  },
  {
    id: 'discord',
    make: (id, secret) => discord(secrets(id, secret)),
    verifiesEmail: true,
    routes: {
      authorization: 'https://discord.com/oauth2/authorize',
      token: 'https://discord.com/api/oauth2/token',
      json: {
        'https://discord.com/api/users/@me': (user) => ({
          id: user.sub,
          username: 'ada',
          global_name: user.name,
          email: user.email,
          verified: user.emailVerified,
          avatar: 'abc',
        }),
      },
    },
  },
  {
    id: 'gitlab',
    make: (id, secret) => gitlab(secrets(id, secret)),
    verifiesEmail: true,
    routes: {
      authorization: 'https://gitlab.com/oauth/authorize',
      token: 'https://gitlab.com/oauth/token',
      jwks: 'https://gitlab.com/oauth/discovery/keys',
      issuer: 'https://gitlab.com',
    },
  },
  {
    id: 'linkedin',
    make: (id, secret) => linkedin(secrets(id, secret)),
    verifiesEmail: true,
    routes: {
      authorization: 'https://www.linkedin.com/oauth/v2/authorization',
      token: 'https://www.linkedin.com/oauth/v2/accessToken',
      jwks: 'https://www.linkedin.com/oauth/openid/jwks',
      issuer: 'https://www.linkedin.com/oauth',
    },
  },
  {
    id: 'facebook',
    make: (id, secret) => facebook(secrets(id, secret)),
    verifiesEmail: false,
    routes: {
      authorization: 'https://www.facebook.com/v26.0/dialog/oauth',
      token: 'https://graph.facebook.com/v26.0/oauth/access_token',
      json: {
        'https://graph.facebook.com/v26.0/me?fields=id,name,email,picture': (user) => ({
          id: user.sub,
          name: user.name,
          email: user.email,
          picture: { data: { url: 'https://graph.example/pic' } },
        }),
      },
    },
  },
  {
    id: 'x',
    make: (id, secret) => x(secrets(id, secret)),
    verifiesEmail: true,
    routes: {
      authorization: 'https://x.com/i/oauth2/authorize',
      token: 'https://api.x.com/2/oauth2/token',
      json: {
        'https://api.x.com/2/users/me?user.fields=profile_image_url,confirmed_email': (user) => ({
          data: {
            id: user.sub,
            name: user.name,
            username: 'ada',
            ...(user.emailVerified ? { confirmed_email: user.email } : {}),
          },
        }),
      },
    },
  },
  {
    id: 'slack',
    make: (id, secret) => slack(secrets(id, secret)),
    verifiesEmail: true,
    routes: {
      pkce: false,
      authorization: 'https://slack.com/openid/connect/authorize',
      token: 'https://slack.com/api/openid.connect.token',
      jwks: 'https://slack.com/openid/connect/keys',
      issuer: 'https://slack.com',
    },
  },
  {
    id: 'amazon',
    make: (id, secret) => amazon(secrets(id, secret)),
    verifiesEmail: false,
    routes: {
      authorization: 'https://www.amazon.com/ap/oa',
      token: 'https://api.amazon.com/auth/o2/token',
      json: {
        'https://api.amazon.com/user/profile': (user) => ({
          user_id: user.sub,
          name: user.name,
          email: user.email,
        }),
      },
    },
  },
  {
    id: 'asana',
    make: (id, secret) => asana(secrets(id, secret)),
    verifiesEmail: true,
    routes: {
      authorization: 'https://app.asana.com/-/oauth_authorize',
      token: 'https://app.asana.com/-/oauth_token',
      jwks: 'https://app.asana.com/api/1.0/openid_connect/jwks',
      issuer: 'https://app.asana.com/api/1.0',
    },
  },
  {
    id: 'atlassian',
    make: (id, secret) => atlassian(secrets(id, secret)),
    verifiesEmail: false,
    routes: {
      authorization: 'https://auth.atlassian.com/authorize',
      token: 'https://auth.atlassian.com/oauth/token',
      tokenFormat: 'json',
      json: {
        [ATLASSIAN_ME]: (user) => ({ account_id: user.sub, name: user.name, email: user.email }),
      },
    },
  },
  {
    id: 'cognito',
    make: (id, secret) =>
      cognito({ ...secrets(id, secret), domain: COGNITO, userPoolId: 'us-east-1_AbC123' }),
    verifiesEmail: true,
    routes: {
      authorization: `${COGNITO}/oauth2/authorize`,
      token: `${COGNITO}/oauth2/token`,
      jwks: `${COGNITO_ISSUER}/.well-known/jwks.json`,
      issuer: COGNITO_ISSUER,
    },
  },
  {
    id: 'dropbox',
    make: (id, secret) => dropbox(secrets(id, secret)),
    verifiesEmail: true,
    routes: {
      authorization: 'https://www.dropbox.com/oauth2/authorize',
      token: 'https://api.dropboxapi.com/oauth2/token',
      jwks: 'https://www.dropbox.com/.well-known/jwks',
      issuer: 'https://www.dropbox.com',
    },
  },
]
