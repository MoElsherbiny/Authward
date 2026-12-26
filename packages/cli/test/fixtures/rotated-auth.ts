import { type Adapter, createAuth } from '@authward/core'

const { rotatedAdapter } = globalThis as unknown as { rotatedAdapter: Adapter }

/** An app after a rotation. The test puts the database it seeded on `globalThis`. */
export const auth = createAuth({
  secret: 'Zq8Wn3Lp6Rt1Vy4Bx7Cm2Dk5Fh9Gj0Hs3Ka8',
  previousSecrets: ['k9X2mQ7vL4pR8sT1wY6zA3bC5dE0fG2hJ7nM'],
  database: rotatedAdapter,
})
