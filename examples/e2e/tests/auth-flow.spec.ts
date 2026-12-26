import { expect, test } from '@playwright/test'

const password = 'correct horse battery'

test('sign-up, protected page, sign-out and sign-in', async ({ request }, testInfo) => {
  const email = `ada-${testInfo.project.name}-${Date.now()}@example.com`

  // Signed out, the protected page sends you to sign in (SSR apps redirect; Vue SPA renders client-side).
  if (testInfo.project.name !== 'vue') {
    const anonymous = await request.get('/', { maxRedirects: 0 })
    expect([302, 303, 307]).toContain(anonymous.status())
    expect(anonymous.headers().location).toContain('/sign-in')
  }

  // Sign up, which also signs in.
  const signUp = await request.post('/api/auth/sign-up/email', {
    data: { email, password, name: 'Ada' },
  })
  expect(signUp.status()).toBe(200)
  if (testInfo.project.name === 'vue') {
    const session = await request.get('/api/auth/get-session')
    expect((await session.json())?.user?.name).toBe('Ada')
  } else {
    await expect(await request.get('/')).toBeOK()
    expect(await (await request.get('/')).text()).toContain('Ada')
  }

  // Sign out, and the page is closed again.
  expect((await request.post('/api/auth/sign-out', { data: {} })).status()).toBe(200)
  if (testInfo.project.name === 'vue') {
    const after = await request.get('/api/auth/get-session')
    expect((await after.json())?.user ?? null).toBeNull()
  } else {
    expect((await request.get('/', { maxRedirects: 0 })).status()).not.toBe(200)
  }

  // Sign in with the same account, and the page opens.
  const signIn = await request.post('/api/auth/sign-in/email', { data: { email, password } })
  expect(signIn.status()).toBe(200)
  if (testInfo.project.name === 'vue') {
    const session = await request.get('/api/auth/get-session')
    expect((await session.json())?.user?.name).toBe('Ada')
  } else {
    expect(await (await request.get('/')).text()).toContain('Ada')
  }

  // A wrong password is turned away.
  const wrong = await request.post('/api/auth/sign-in/email', {
    data: { email, password: 'not the password' },
  })
  expect(wrong.status()).toBe(401)
})
