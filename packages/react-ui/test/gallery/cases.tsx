import { accountCases, signInCases } from './auth-cases'
import { organizationCases } from './org-cases'
import { requestCases } from './request-cases'
import type { GalleryCase } from './types'

export type { GalleryCase } from './types'

/** Every screen the gallery shows, in the order the docs list them. */
export const galleryCases: readonly GalleryCase[] = [
  ...signInCases,
  ...requestCases,
  ...accountCases,
  ...organizationCases,
]
