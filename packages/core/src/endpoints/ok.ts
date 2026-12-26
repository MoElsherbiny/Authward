import { createEndpoint, type Endpoint } from '../http/endpoint'

/** What `GET /ok` answers. */
export interface OkResult {
  readonly ok: true
}

/** `GET /ok`: a health check that answers `{ ok: true }` when Authward is running. */
export const ok: Endpoint<'/ok', 'GET', undefined, undefined, OkResult> = createEndpoint(
  '/ok',
  { method: 'GET' },
  (): OkResult => ({ ok: true }),
)
