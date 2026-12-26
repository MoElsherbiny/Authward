import { authHandlers } from '../../../../../../src'
import { auth } from '../../../auth'

export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = authHandlers(auth)
