import { type AuthContext, isAuthwardError } from '@authward/core'
import { readForm, resultURL, runStepUp, runUserAction } from './actions'
import { AuthBridge } from './bridge'
import { sameOrigin, validFormToken } from './csrf'
import { DashboardData } from './data'
import { ExportLimiter, exportLog } from './export'
import { allows, checkGate, type Gate, sessionAccessCheck } from './guard'
import type { SafeHtml } from './html'
import { page, SECURITY_HEADERS, seeOther } from './layout'
import { resolveDashboard } from './options'
import { forbiddenPage, notFoundPage, signedOutPage, stepUpPage } from './pages/gate'
import { renderPage } from './routes'
import { runServerAction, ServerApi } from './server-api'
import type { Dashboard, DashboardOptions, ResolvedDashboard } from './types'

type AuthLike = {
  readonly handler: (request: Request) => Promise<Response>
  readonly $context: Promise<AuthContext>
  /** Server functions, for the pages that use the audit log and webhooks plugins. */
  readonly api?: object
}

type Run = {
  readonly request: Request
  readonly url: URL
  readonly sub: string
  readonly bridge: AuthBridge
  readonly context: AuthContext
  readonly gate: Gate
  readonly title: string
  readonly server: ServerApi
}

const ERROR_HEADERS: Readonly<Record<string, string>> = {
  ...SECURITY_HEADERS,
  'content-type': 'text/plain; charset=utf-8',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
}

function nodeEnv(): string | undefined {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
    ?.env
  return env?.NODE_ENV
}

/** The path inside the dashboard, such as `/users`, or `null` when outside it. */
function subPath(pathname: string, base: string): string | null {
  if (pathname === base || pathname === `${base}/`) return ''
  return pathname.startsWith(`${base}/`) ? pathname.slice(base.length).replace(/\/$/, '') : null
}

async function runExport(
  run: Run,
  settings: ResolvedDashboard,
  form: URLSearchParams,
  limiter: ExportLimiter,
): Promise<Response> {
  const { gate, bridge, context } = run
  if (gate.kind !== 'open') return seeOther(settings.basePath, bridge.cookies)
  const back = `${settings.basePath}/audit-log`
  if (!allows(gate.admin, 'audit-log:read'))
    return seeOther(resultURL({ location: back, error: 'ADMIN_PERMISSION_DENIED' }), bridge.cookies)
  if (!limiter.allow(gate.admin.id, context.now().getTime()))
    return seeOther(resultURL({ location: back, error: 'TOO_MANY_REQUESTS' }), bridge.cookies)
  const file = await exportLog({ ...run, cookies: bridge.cookies }, gate.admin, form)
  return file ?? seeOther(resultURL({ location: back, error: 'NOT_FOUND' }), bridge.cookies)
}

async function post(
  run: Run,
  settings: ResolvedDashboard,
  exportLimiter: ExportLimiter,
): Promise<Response> {
  const { request, bridge, context, gate } = run
  const name = /^\/actions\/([a-z-]{1,32})$/.exec(run.sub)?.[1]
  if (!name) return page('Not found', notFoundPage(settings.basePath), { status: 404 })
  if (gate.kind === 'signed-out' || gate.kind === 'forbidden')
    return page('No access', forbiddenPage(), { status: 403 })
  const form = await readForm(request, settings.maxBodySize)
  const token = form?.get('token') ?? null
  const trusted =
    sameOrigin(request, context.baseURL) &&
    (await validFormToken(context, gate.admin.sessionId, token))
  if (!(form && trusted)) return seeOther(`${settings.basePath}?error=INVALID_FORM`)
  if (name === 'sign-out') {
    await bridge.post('/sign-out', {})
    return seeOther(settings.afterSignOutURL, bridge.cookies)
  }
  if (name === 'step-up')
    return seeOther(resultURL(await runStepUp(bridge, settings.basePath, form)), bridge.cookies)
  if (gate.kind !== 'open') return seeOther(settings.basePath)
  if (name === 'export-audit-log') return runExport(run, settings, form, exportLimiter)
  const result =
    (await runServerAction(run, gate.admin, settings.basePath, name, form)) ??
    (await runUserAction(bridge, settings.basePath, name, form))
  return seeOther(resultURL(result), bridge.cookies)
}

async function get(run: Run, settings: ResolvedDashboard): Promise<Response> {
  const { gate, bridge, url, context } = run
  const show = (body: SafeHtml, status = 200) =>
    page(`${run.title} admin`, body, { status, cookies: bridge.cookies })
  if (gate.kind === 'signed-out') return show(signedOutPage(settings.signInURL), 401)
  if (gate.kind === 'forbidden') return show(forbiddenPage(), 403)
  if (gate.kind === 'step-up')
    return show(
      stepUpPage({ base: settings.basePath, admin: gate.admin, twoFactor: gate.twoFactor, url }),
      403,
    )
  const view = {
    url,
    base: settings.basePath,
    admin: gate.admin,
    bridge,
    data: new DashboardData(context),
    now: context.now(),
    frame: (tab: string) => ({ base: settings.basePath, title: run.title, admin: gate.admin, tab }),
    canViewUserSessions: sessionAccessCheck({
      admin: gate.admin,
      bridge,
      server: run.server,
      request: run.request,
    }),
  }
  const body = await renderPage(view, run.sub)
  return body ? show(body) : show(notFoundPage(settings.basePath), 404)
}

/**
 * The admin dashboard: a small app you mount at a route, with pages for users, sessions,
 * organizations, enterprise sign-in, API keys, webhooks and the audit log. Only users the admin plugin lets list users
 * get in, and by default they must confirm a second factor every 15 minutes. Every change
 * goes through an admin route, so it is permission-checked and lands in the audit log.
 * Pages are plain HTML with no scripts, under a strict Content-Security-Policy.
 * @example
 * const dashboard = createDashboard(auth, { basePath: '/auth-admin' })
 * // Send every request under /auth-admin to dashboard.handler.
 * @throws AuthwardError INVALID_OPTIONS for a bad option
 */
export function createDashboard(auth: AuthLike, options: DashboardOptions = {}): Dashboard {
  const settings = resolveDashboard(options)
  const exportLimiter = new ExportLimiter()
  let warnedStepUp = false
  const warnIfInsecure = (context: AuthContext): void => {
    if (settings.stepUpWithin !== false || warnedStepUp || nodeEnv() !== 'production') return
    warnedStepUp = true
    context.logger.warn(
      'dashboard.stepUpWithin is false in production. Enable step-up authentication for admin dashboard access.',
    )
  }
  if (settings.stepUpWithin === false && nodeEnv() === 'production') {
    void auth.$context.then(warnIfInsecure, () => {})
  }
  async function handle(request: Request, context: AuthContext): Promise<Response> {
    const url = new URL(request.url)
    const sub = subPath(url.pathname, settings.basePath)
    if (sub === null) return page('Not found', notFoundPage(settings.basePath), { status: 404 })
    const isPost = request.method === 'POST'
    if (!(isPost || request.method === 'GET' || request.method === 'HEAD'))
      return new Response(null, { status: 405, headers: { allow: 'GET, HEAD, POST' } })
    const bridge = new AuthBridge(auth, context, request)
    const gate = await checkGate(bridge, context, settings)
    const title = settings.title ?? context.appName
    const server = new ServerApi(auth.api)
    const run: Run = { request, url, sub, bridge, context, gate, title, server }
    return isPost ? post(run, settings, exportLimiter) : get(run, settings)
  }
  return {
    basePath: settings.basePath,
    async handler(request: Request): Promise<Response> {
      const context = await auth.$context
      warnIfInsecure(context)
      try {
        return await handle(request, context)
      } catch (error) {
        if (isAuthwardError(error) && error.status === 413) {
          return new Response(error.message, { status: 413, headers: ERROR_HEADERS })
        }
        context.logger.error('The admin dashboard failed to answer.', error)
        return new Response('Something went wrong.', { status: 500, headers: ERROR_HEADERS })
      }
    },
  }
}
