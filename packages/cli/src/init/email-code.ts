import type { Answers, Email } from './options'

/** One email provider: its sender, the variables it reads and any extra packages. */
interface Provider {
  readonly sender: string
  /** The sender call. `read` turns a variable name into the code that reads it. */
  readonly call: (read: (name: string) => string) => string
  readonly keys: readonly string[]
  readonly imports?: readonly string[]
}

const PROVIDERS: Readonly<Partial<Record<Email, Provider>>> = {
  resend: {
    sender: 'resendSender',
    call: (read) => `resendSender({ apiKey: ${read('RESEND_API_KEY')} })`,
    keys: ['RESEND_API_KEY'],
  },
  postmark: {
    sender: 'postmarkSender',
    call: (read) => `postmarkSender({ serverToken: ${read('POSTMARK_SERVER_TOKEN')} })`,
    keys: ['POSTMARK_SERVER_TOKEN'],
  },
  sendgrid: {
    sender: 'sendgridSender',
    call: (read) => `sendgridSender({ apiKey: ${read('SENDGRID_API_KEY')} })`,
    keys: ['SENDGRID_API_KEY'],
  },
  ses: {
    sender: 'sesSender',
    call: (read) =>
      [
        'sesSender({',
        `      region: ${read('AWS_REGION')},`,
        '      credentials: {',
        `        accessKeyId: ${read('AWS_ACCESS_KEY_ID')},`,
        `        secretAccessKey: ${read('AWS_SECRET_ACCESS_KEY')},`,
        '      },',
        '    })',
      ].join('\n'),
    keys: ['AWS_REGION', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY'],
  },
  smtp: {
    sender: 'nodemailerSender',
    call: (read) => `nodemailerSender(createTransport(${read('SMTP_URL')}))`,
    keys: ['SMTP_URL'],
    imports: ["import { createTransport } from 'nodemailer'"],
  },
}

/** The code that sends verification and password reset emails. */
export interface EmailCode {
  readonly imports: readonly string[]
  /** A function declared before `createAuth`. */
  readonly setup: readonly string[]
  /** The `sendResetPassword` callback, or nothing when email is off. */
  readonly reset: string | undefined
  /** The `sendVerificationEmail` callback, or nothing when new accounts aren't verified. */
  readonly verify: string | undefined
}

/** The environment variables the chosen email provider reads. */
export function emailKeys(answers: Answers): string[] {
  const provider = PROVIDERS[answers.email]
  return provider ? ['EMAIL_FROM', ...provider.keys] : []
}

const PRINT_LINK = [
  '/** Prints the link in your terminal. Set up a real email sender before you launch. */',
  'async function printLink(email: { user: { email: string }; url: string }): Promise<void> {',
  "  if (!['localhost', '127.0.0.1'].includes(new URL(email.url).hostname))",
  "    throw new Error('Set up an email sender. Links are printed only on localhost.')",
  // biome-ignore lint/suspicious/noTemplateCurlyInString: this is the text of the generated file.
  '  console.info(`\\nEmail to ${email.user.email}: ${email.url}\\n`)',
  '}',
]

/** Builds the email code. A Worker passes `env`, since its settings arrive with each request. */
export function emailCode(
  answers: Answers,
  read: (name: string) => string,
  worker = false,
): EmailCode {
  if (answers.email === 'none')
    return { imports: [], setup: [], reset: undefined, verify: undefined }
  // The demo skips verification, so the first sign-up works without opening the terminal.
  const verified = answers.mode !== 'quick'
  const provider = PROVIDERS[answers.email]
  if (!provider)
    return {
      imports: [],
      setup: PRINT_LINK,
      reset: 'printLink',
      verify: verified ? 'printLink' : undefined,
    }
  const value = (name: string): string => (worker ? read(name) : `${read(name)} ?? ''`)
  const make = worker ? 'emails(env)' : 'emails()'
  const callback = (name: string): string => `(email, request) => ${make}.${name}(email, request)`
  return {
    imports: [
      `import { authEmails, ${provider.sender} } from '@authward/email-templates'`,
      ...(provider.imports ?? []),
    ],
    setup: [
      '/** Your emails. Built when one is sent, so the CLI can read this file without the keys. */',
      `const emails = (${worker ? 'env: AuthEnv' : ''}) =>`,
      '  authEmails({',
      "    appName: 'My app',",
      `    from: ${value('EMAIL_FROM')},`,
      `    send: ${provider.call(value)},`,
      '  })',
    ],
    reset: callback('sendResetPassword'),
    verify: verified ? callback('sendVerificationEmail') : undefined,
  }
}
