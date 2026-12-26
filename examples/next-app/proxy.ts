import { getSessionCookie } from '@authward/next'
import { type NextRequest, NextResponse } from 'next/server'

// A fast check that only looks for the cookie. Pages still check the session itself.
export function proxy(request: NextRequest) {
  if (!getSessionCookie(request))
    return NextResponse.redirect(new URL('/auth/sign-in', request.url))
  return NextResponse.next()
}

export const config = { matcher: ['/'] }
