<script setup lang="ts">
import { safeRedirect } from '@authward/ui-core'
import { AuthUIProvider, ForgotPassword, SignIn, SignUp, UserButton } from '@authward/vue-ui'
import { watchEffect } from 'vue'
import { authClient } from './auth-client.ts'

// A tiny router: each path shows one screen. Use vue-router in a real app.
const path = location.pathname
const session = authClient.useSession()
const next = safeRedirect(new URLSearchParams(location.search).get('next'), '/')
const go = (url: string) => location.assign(url)

// The home page is for signed-in people only.
watchEffect(() => {
  if (path === '/' && !session.value.isPending && !session.value.data) go('/sign-in?next=/')
})
</script>

<template>
  <AuthUIProvider
    :client="authClient"
    :links="{ signIn: '/sign-in', signUp: '/sign-up', forgotPassword: '/forgot-password' }"
  >
    <main class="page">
      <template v-if="path === '/sign-in'">
        <SignIn @signed-in="go(next)" />
      </template>
      <template v-else-if="path === '/sign-up'">
        <SignUp @signed-in="go('/')" />
      </template>
      <template v-else-if="path === '/forgot-password'">
        <ForgotPassword resetURL="/reset-password" />
      </template>
      <template v-else-if="session.data">
        <header class="bar">
          <h1>Hello {{ session.data.user.name }}</h1>
          <UserButton :user="session.data.user" @sign-out="go('/sign-in')" />
        </header>
      </template>
    </main>
  </AuthUIProvider>
</template>

<style>
body {
  margin: 0;
  font-family: 'Cairo Variable', system-ui, sans-serif;
}
.page {
  display: grid;
  min-height: 100vh;
  place-items: center;
  padding: 24px;
}
.bar {
  display: flex;
  gap: 16px;
  align-items: center;
}
</style>
