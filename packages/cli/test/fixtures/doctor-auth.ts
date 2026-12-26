import { type AuthPlugin, createAuth } from '@authward/core'
import { memoryAdapter } from '@authward/memory'

// Stand-ins for the real plugins: doctor reads only their ids.
const auditLog: AuthPlugin = { id: 'audit-log' }
const twoFactor: AuthPlugin = { id: 'two-factor' }

// The test sets DOCTOR_TEST_SECRET, as a deployment would set AUTH_SECRET.
export const auth = createAuth({
  secret: process.env.DOCTOR_TEST_SECRET ?? '',
  baseURL: 'https://app.example.com',
  trustedOrigins: ['https://admin.example.com'],
  database: memoryAdapter(),
  advanced: { ipAddressHeaders: ['cf-connecting-ip'] },
  plugins: [auditLog, twoFactor],
})
