import type { OAuthProvider, ProviderOptions } from '../oauth/types'
import { endsAccessToken } from './revocation'
import { idText, record, text } from './shared'

/** Options for {@link kakao}. */
export interface KakaoOptions extends ProviderOptions {}

const ME = 'https://kapi.kakao.com/v2/user/me'

/**
 * Sign in with Kakao. Users are asked for the consent items set in your Kakao app, so turn on
 * the email item there. The email is verified only when Kakao marks it both valid and
 * verified: an email that is no longer valid now belongs to another Kakao account.
 * @see https://developers.kakao.com/docs/en/kakaologin/rest-api
 */
export function kakao(options: KakaoOptions): OAuthProvider {
  const provider: OAuthProvider = {
    ...options,
    id: 'kakao',
    name: 'Kakao',
    scopeSeparator: ',',
    defaultScopes: [],
    endpoints: {
      authorization: 'https://kauth.kakao.com/oauth/authorize',
      token: 'https://kauth.kakao.com/oauth/token',
      userInfo: ME,
    },
    getProfile: async (input) => {
      const user = record(await input.getJson(ME))
      const account = record(user.kakao_account)
      const profile = record(account.profile)
      const email = text(account.email)
      const checked = account.is_email_valid === true && account.is_email_verified === true
      return {
        id: idText(user.id) ?? '',
        email,
        emailVerified: email !== undefined && checked,
        name: text(profile.nickname),
        image: text(profile.profile_image_url),
        raw: user,
      }
    },
  }
  return endsAccessToken(provider, (token) => ({
    url: 'https://kapi.kakao.com/v1/user/unlink',
    init: { method: 'POST', headers: { authorization: `Bearer ${token}` } },
  }))
}
