import { createFileRoute } from '@tanstack/react-router'
import { authHandlers } from '../../../../../../src'
import { auth } from '../../../auth'

export const Route = createFileRoute('/api/auth/$')({ server: { handlers: authHandlers(auth) } })
