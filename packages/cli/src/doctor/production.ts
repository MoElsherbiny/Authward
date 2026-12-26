import { type LoadedAuth, NO_ADAPTER } from '../load-config'
import { type Env, error, type Finding, info, warn } from './types'
import { publicUrlOf } from './url-checks'

/** Extra deployment checks requested explicitly with doctor --production. */
export function productionChecks(loaded: LoadedAuth, env: Env): Finding[] {
  const options = loaded.options
  const findings: Finding[] = []
  if (loaded.adapter.id === NO_ADAPTER)
    findings.push(warn('Storage is unverified. Check the deployed runtime bindings.'))
  if (loaded.adapter.id === 'memory')
    findings.push(error('Production requires persistent storage.'))
  const value = publicUrlOf(options, env)
  const url = value ? URL.parse(value) : null
  if (
    url?.protocol !== 'https:' ||
    url.username ||
    url.password ||
    ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    url.hostname.endsWith('.localhost')
  )
    findings.push(error('Set the public HTTPS URL before deployment.'))
  if (options.emailAndPassword?.enabled && (options.emailAndPassword.minPasswordLength ?? 15) < 15)
    findings.push(warn('Review password policy. Use 15 or more characters.'))
  findings.push(
    info(
      'Check deployment secrets, TLS, email delivery and schema status in the target environment.',
    ),
  )
  return findings
}
