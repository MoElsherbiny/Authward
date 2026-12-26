import { getSession } from '@authward/next'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { auth } from '../lib/auth'

export default async function Home() {
  const session = await getSession(auth, await headers())
  if (!session) redirect('/sign-in')
  const { name, company } = session.user
  return (
    <main>
      <h1>
        Hello {name}
        {company ? ` from ${company}` : ''}
      </h1>
    </main>
  )
}
