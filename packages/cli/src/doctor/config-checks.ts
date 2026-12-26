import { error, type Finding, info, ok, type RawOptions, warn } from './types'

function cookieChecks(options: RawOptions): Finding[] {
  const advanced = options.advanced ?? {}
  const findings: Finding[] = []
  if (advanced.disableCSRFCheck === true)
    findings.push(error('`disableCSRFCheck` is on, so other sites can send forms as your users.'))
  if (advanced.useSecureCookies === false)
    findings.push(warn('`useSecureCookies` is off. Cookies may travel over plain http.'))
  if (advanced.crossSubDomainCookies?.enabled === true)
    findings.push(info('Cookies are shared with every subdomain. Make sure you trust them all.'))
  if (advanced.ipAddressHeaders?.some((name) => name.toLowerCase() === 'x-forwarded-for'))
    findings.push(
      info('Client IPs come from X-Forwarded-For. Trust it only behind a proxy that sets it.'),
    )
  if (findings.length === 0) findings.push(ok('Cookie and CSRF settings use the safe defaults.'))
  return findings
}

/** Limits count per IP. With no trusted header there is no IP, and core skips every limit. */
function countsNobody(options: RawOptions): boolean {
  return (options.advanced?.ipAddressHeaders ?? []).length === 0
}

function rateLimitChecks(options: RawOptions): Finding[] {
  const limit = options.rateLimit ?? {}
  if (limit.enabled === false)
    return [warn('Rate limits are off. Turn them on unless your proxy limits sign-in requests.')]
  if (countsNobody(options))
    return [
      warn(
        "`advanced.ipAddressHeaders` is empty. Behind a proxy or on a serverless host, visitors then share one rate limit on sign-in and have none elsewhere. Set it to the header your host puts the visitor's IP in. A Node server that visitors reach directly needs nothing.",
      ),
    ]
  if (limit.store) return [ok('Rate limits are on, in your own store.')]
  const secondary = options.secondaryStorage
  // Core's own default: a secondary store that can't count hands the job to the database.
  const counts = typeof secondary?.increment === 'function' ? 'secondary-storage' : 'database'
  const storage = limit.storage ?? (secondary ? counts : 'memory')
  if (storage === 'database') return [ok('Rate limits are on, shared through the database.')]
  if (storage === 'secondary-storage')
    return [ok('Rate limits are on, shared through secondary storage.')]
  return [
    info(
      "Rate limits and account lockout count in memory, per server. With several servers or on serverless, set `rateLimit: { storage: 'database' }`.",
    ),
  ]
}

function emailChecks(options: RawOptions, partial: boolean): Finding[] {
  const email = options.emailAndPassword
  if (email?.enabled !== true) return []
  const findings: Finding[] = []
  // A Worker file adds its senders per request, where doctor can't see them.
  const where = partial ? ' in `authOptions`. Check that the function that builds auth adds it' : ''
  const sendsVerification = Boolean(options.emailVerification?.sendVerificationEmail)
  if (email.requireEmailVerification && !sendsVerification)
    findings.push(
      partial
        ? warn(`Email verification is required, but there is no \`sendVerificationEmail\`${where}.`)
        : error('Email verification is required, but no `sendVerificationEmail` is set.'),
    )
  if (!(email.requireEmailVerification ?? sendsVerification))
    findings.push(
      partial
        ? warn(`No \`sendVerificationEmail\`${where}.`)
        : warn('Email verification is off, so sign-up shows whether an address has an account.'),
    )
  if (!email.sendResetPassword)
    findings.push(
      warn(
        partial
          ? `No \`sendResetPassword\`${where}.`
          : 'No `sendResetPassword`, so people who forget a password are stuck.',
      ),
    )
  if (email.checkLeakedPasswords === false) findings.push(info('Leaked password checks are off.'))
  if (findings.length === 0) findings.push(ok('Email and password settings look right.'))
  return findings
}

function pluginIds(options: RawOptions): string[] {
  return (options.plugins ?? []).map((plugin) => plugin.id)
}

function pluginChecks(options: RawOptions): Finding[] {
  const ids = pluginIds(options)
  const findings: Finding[] = []
  const audit = ids.indexOf('audit-log')
  const privacy = ids.indexOf('privacy')
  if (audit >= 0 && privacy >= 0 && privacy < audit)
    findings.push(
      error('List `privacy` after `auditLog`, so deleting an account is audited first.'),
    )
  if (audit < 0) findings.push(info('No audit log. `auditLog()` keeps a signed security record.'))
  if (!ids.includes('two-factor') && !ids.includes('passkey'))
    findings.push(info('No two-factor or passkey plugin, so sign-in rests on one factor.'))
  if (ids.includes('webhooks') && !options.advanced?.waitUntil)
    findings.push(
      info(
        '`webhooks` is on without `advanced.waitUntil`. A serverless host may stop before a delivery is sent, so set it there. Run `auth.api.processWebhookDeliveries()` on a schedule so retries never wait for the next event.',
      ),
    )
  findings.push(
    info(
      ids.includes('privacy')
        ? 'Run `auth.api.runPrivacyRetention()` every day, so expired rows and scheduled deletions are cleaned up.'
        : 'Run `auth.api.purgeExpired()` every day, so expired sessions, tokens and counters are cleaned up.',
    ),
  )
  if (ids.length > 0) findings.push(ok(`Plugins: ${ids.join(', ')}.`))
  return findings
}

/**
 * Checks cookies, rate limits, email settings and plugins. `partial` is for a file that
 * exports only `authOptions`, where settings can be added later.
 */
export function configChecks(options: RawOptions, partial = false): Finding[] {
  return [
    ...cookieChecks(options),
    ...rateLimitChecks(options),
    ...emailChecks(options, partial),
    ...pluginChecks(options),
  ]
}
