// The `authClient` of a React Native sample, typed from `./auth`.
import type { ExpoClientOptions } from '@authward/expo'
import { createExpoClient } from '@authward/expo/react'
import type { auth } from './auth'

declare const options: ExpoClientOptions

export const authClient = createExpoClient<typeof auth>(options)
