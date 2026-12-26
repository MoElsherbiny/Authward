import type { ReactNode } from 'react'
import type { AuthUIProviderProps } from '../../src'
import type { FakeClient } from '../render'

/** One screen in the gallery: how it looks, what data it shows, and the code to copy. */
export interface GalleryCase {
  readonly id: string
  readonly title: string
  readonly group: 'Sign in' | 'Account' | 'Organizations'
  readonly code: string
  readonly seed?: (client: FakeClient) => void
  /** Provider settings, such as what the server has on. */
  readonly settings?: Omit<AuthUIProviderProps, 'client' | 'children'>
  readonly node: ReactNode
}
