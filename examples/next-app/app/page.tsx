import { getSession } from '@authward/next'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { auth } from '../lib/auth'

// The proxy only checked that a cookie exists. This is the real check.
export default async function Home() {
  const session = await getSession(auth, await headers())
  if (!session) redirect('/auth/sign-in')
  return (
    <main>
      <h1>Hello {session.user.name}</h1>
      <a href="/auth/account">Account settings</a>
    </main>
  )
}
