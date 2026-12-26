'use client'

import { addPasskey, signInWithPasskey } from '@authward/passkey/client'
import { AuthPage, type AuthPageRoute, type AuthPageSession } from '@authward/react-ui'
import { useRouter } from 'next/navigation'
import { authClient } from '../../../lib/auth-client'

type PasskeyPrompts = NonNullable<Parameters<typeof AuthPage>[0]['passkey']>

// The browser's own passkey prompts. They stay out of the bundle of apps that don't use them.
const passkey: PasskeyPrompts = {
  signIn: (options) => signInWithPasskey(authClient, options),
  register: (options) => addPasskey(authClient, options),
}

// The screens run in the browser; the page above picked the route and checked the session.
export function AuthScreen(props: { route: AuthPageRoute; session: AuthPageSession | null }) {
  const router = useRouter()
  return (
    <AuthPage
      client={authClient}
      passkey={passkey}
      route={props.route}
      session={props.session}
      navigate={(url) => router.push(url)}
      onSessionChange={() => router.refresh()}
    />
  )
}
