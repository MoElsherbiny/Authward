import type { Logger } from '../logger/logger'
import type { AuthOptions, ResolvedOptions } from './types'

/** Logs settings that work but leave a gap, once, when the instance is made. */
export function warnAboutSetup(
  options: AuthOptions,
  resolved: ResolvedOptions,
  logger: Logger,
): void {
  if (resolved.baseURL === undefined && resolved.baseURLFor === undefined)
    logger.warn(
      'baseURL is not set. Links and callbacks then work only on localhost and trustedOrigins. ' +
        'Set baseURL or AUTH_URL.',
    )
  if (resolved.changeEmailEnabled && !options.user?.changeEmail?.sendChangeEmailConfirmation)
    logger.warn(
      'user.changeEmail is on without sendChangeEmailConfirmation, so the current address is ' +
        'told about a change but not asked. Set it so a stolen session cannot move the account.',
    )
}
