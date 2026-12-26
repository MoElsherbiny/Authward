// A Worker's auth file: its database exists only per request, so it exports options.
export const authOptions = {
  emailAndPassword: { enabled: true },
  user: { additionalFields: { company: { type: 'string', required: false } } },
} as const
