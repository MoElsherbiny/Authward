import { getSession } from '@authward/next'
import { authPageRedirect, resolveAuthPage, toAuthPageSession } from '@authward/ui-core'
import { headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { auth } from '../../../lib/auth'
import { AuthScreen } from './auth-screen'

interface Props {
  readonly params: Promise<{ path?: string[] }>
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}

// Every page under /auth: sign-in, sign-up, password reset, email checks and settings.
export default async function AuthRoute(props: Props) {
  const [{ path = [] }, search] = await Promise.all([props.params, props.searchParams])
  const route = resolveAuthPage(path, search, { home: '/' })
  if (!route) notFound()
  const data = await getSession(auth, await headers())
  // Signed-out people can't open the settings, and signed-in people don't need the sign-in form.
  const elsewhere = authPageRedirect(route, data !== null)
  if (elsewhere) redirect(elsewhere)
  // Only what the screens need reaches the browser.
  return <AuthScreen route={route} session={data && toAuthPageSession(data)} />
}
