import { afterSignIn, type TwoFactorData } from '../after-sign-in'
import {
  type AppSignIn,
  type FlowOptions,
  httpsURL,
  post,
  returnURLs,
  type UiClient,
} from '../client'
import { baseOf, createEngine } from '../flow'
import type { FlowBase } from '../types'
import { email } from '../validate'

/** Settings for {@link ssoFlow}. */
export interface SsoOptions extends FlowOptions {
  /** The kinds of connection to look in, in order. Default `['sso']`. */
  readonly connections?: readonly ('sso' | 'saml')[] | undefined
  /** The email to start with. */
  readonly email?: string | null | undefined
  /** Runs the sign-in inside an app, such as `signInSso` from `@authward/expo`. */
  readonly signInSso?: AppSignIn | undefined
}

/** `leaving` while the browser opens the company's page. The rest are for apps. */
export type SsoStep = 'form' | 'leaving' | 'two-factor' | 'done'

/** Single sign-on: finds the company's sign-in page from a work email. */
export interface SsoFlow extends FlowBase<'email', SsoStep, TwoFactorData> {
  /**
   * Returns the company's sign-in page to send the browser to, or `null` when it failed or
   * the app finished the sign-in by itself.
   */
  readonly submit: () => Promise<string | null>
}

const NOT_HERE = new Set(['SSO_NOT_FOUND', 'SAML_NOT_FOUND', 'NOT_FOUND'])

/** Creates the SSO flow. Needs the `sso` or `saml` plugin. */
export function ssoFlow(client: UiClient, options: SsoOptions = {}): SsoFlow {
  const engine = createEngine<'email', SsoStep, TwoFactorData>('form', {
    email: options.email ?? '',
  })
  const kinds = options.connections?.length ? options.connections : (['sso'] as const)

  const submit = async (): Promise<string | null> => {
    let url: string | null = null
    await engine.run({ rules: { email: [email] } }, async () => {
      const address = engine.get().values.email.trim()
      if (options.signInSso) return afterSignIn(client, await options.signInSso(address))
      const body = { email: address, ...returnURLs(options), disableRedirect: true }
      let error = { status: 404, code: 'SSO_NOT_FOUND', message: '' }
      for (const kind of kinds) {
        const result = await post<{ url?: string }>(client, `/sign-in/${kind}`, body)
        url = httpsURL(result.data)
        if (url) return { step: 'leaving' }
        if (result.error && !NOT_HERE.has(result.error.code)) error = result.error
      }
      return { error }
    })
    return url
  }
  return { ...baseOf(engine), submit }
}
