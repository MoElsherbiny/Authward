import { createRouter } from '@tanstack/react-router'
import { routeTree } from '../../generated/route-tree.gen'

export const getRouter = () => createRouter({ routeTree })
