import { randomBytes } from 'node:crypto'
import { auth } from './auth.ts'

const PEOPLE = [
  'Grace Hopper',
  'Alan Turing',
  'Katherine Johnson',
  'Linus Torvalds',
  'Margaret Hamilton',
  'Tim Berners-Lee',
  'Radia Perlman',
  'Dennis Ritchie',
]

/** Signs a person in with the server API and returns headers that carry their session. */
async function sessionHeaders(email: string, password: string): Promise<Headers> {
  const response = await auth.api.signInEmail({ body: { email, password }, asResponse: true })
  const cookie = response.headers
    .getSetCookie()
    .map((header) => header.slice(0, header.indexOf(';')))
    .join('; ')
  return new Headers({ cookie })
}

function slug(name: string): string {
  return name.toLowerCase().replace(/[^a-z]+/g, '.')
}

/** Creates an account and returns its id. This app signs people up without verification. */
async function createAccount(name: string, email: string, password: string): Promise<string> {
  const { user } = await auth.api.signUpEmail({ body: { name, email, password } })
  if (!user) throw new Error('Demo accounts need sign-up without email verification.')
  return user.id
}

/**
 * Fills the in-memory database with demo data for the admin dashboard: an admin, a few
 * users, an organization, an API key and a banned user. Every step goes through Authward,
 * so the audit log has real events. Demo use only: the data is gone when the app stops.
 */
export async function seedDemo(): Promise<void> {
  const context = await auth.$context
  const given = process.env.DEMO_ADMIN_PASSWORD
  const password = given ?? randomBytes(12).toString('base64url')
  const adminEmail = 'admin@example.com'
  const adminId = await createAccount('Demo admin', adminEmail, password)
  await context.store.update('user', [{ field: 'id', value: adminId }], { role: 'admin' })
  const ids: string[] = []
  for (const name of PEOPLE) {
    const email = `${slug(name)}@example.com`
    ids.push(await createAccount(name, email, password))
  }
  const grace = await sessionHeaders(`${slug(PEOPLE[0] ?? '')}@example.com`, password)
  await auth.api.createOrganization({
    headers: grace,
    body: { name: 'Compiler Club', slug: 'compiler-club' },
  })
  await auth.api.createApiKey({ headers: grace, body: { name: 'Nightly build' } })
  const boss = await sessionHeaders(adminEmail, password)
  const banned = ids.at(-1)
  if (banned) await auth.api.banUser({ headers: boss, body: { userId: banned, banReason: 'Demo' } })
  // Only a password this run made up is shown, once, in your own terminal.
  if (!given) console.log(`Demo admin: ${adminEmail} / ${password}`)
}
