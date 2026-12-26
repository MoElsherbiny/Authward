import type { MessageKey } from '@authward/ui-core'
import type { Snippet } from 'svelte'

/** Settings for `Field`. */
export interface FieldProps {
  readonly label: string
  readonly value: string
  readonly onchange: (value: string) => void
  readonly error?: MessageKey | undefined
  readonly errorValues?: Readonly<Record<string, string | number>> | undefined
  readonly hint?: string | undefined
  readonly type?: 'text' | 'email' | 'password' | 'tel' | undefined
  /** Any autofill token, such as `photo`, which the DOM types leave out. */
  readonly autocomplete?: AutoFill | 'photo' | 'username webauthn' | undefined
  readonly inputmode?: 'text' | 'email' | 'numeric' | 'tel' | undefined
  readonly name?: string | undefined
  readonly autofocus?: boolean | undefined
  readonly code?: boolean | undefined
  readonly maxlength?: number | undefined
  /** Extra content beside the input, such as the show password button. */
  readonly action?: Snippet | undefined
}
