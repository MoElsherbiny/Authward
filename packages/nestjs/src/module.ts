import type { ServerResponse } from 'node:http'
import {
  basePathOf,
  type HasHandler,
  type NodeRequest,
  type NodeRequestOptions,
  toNodeHandler,
} from '@authward/node'
import {
  type DynamicModule,
  Inject,
  type InjectionToken,
  type ModuleMetadata,
  type NestModule,
  type OptionalFactoryDependency,
  type Provider,
} from '@nestjs/common'
import { HttpAdapterHost } from '@nestjs/core'
import { AUTHWARD } from './tokens'

const OPTIONS = Symbol('authward.options')

/** Settings for {@link AuthwardModule.forRoot}. */
export interface AuthwardModuleOptions extends NodeRequestOptions {
  /** The Authward instance from `createAuth`. */
  readonly auth: HasHandler
  /**
   * Where the auth routes live: the full path, whatever `setGlobalPrefix` adds to your
   * controllers. Default `basePath` of the auth options, or `/api/auth`.
   */
  readonly basePath?: string
}

/** Settings for {@link AuthwardModule.forRootAsync}. */
export interface AuthwardModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  /** What Nest passes to `useFactory`, in order. */
  readonly inject?: (InjectionToken | OptionalFactoryDependency)[]
  /** Builds the settings, for example with a database connection from a provider. */
  readonly useFactory: (...args: never[]) => AuthwardModuleOptions | Promise<AuthwardModuleOptions>
}

type NodeMiddleware = (request: NodeRequest, response: ServerResponse, next: () => void) => void

function routesOf(options: AuthwardModuleOptions): NodeMiddleware {
  const handler = toNodeHandler(options.auth, options)
  const basePath = basePathOf(options.auth, options.basePath)
  return (request, response, next) => {
    const [path = ''] = (request.originalUrl ?? request.url ?? '').split('?')
    if (path !== basePath && !path.startsWith(`${basePath}/`)) return next()
    void handler(request, response)
  }
}

class AuthwardRoutes implements NestModule {
  constructor(
    private readonly host: HttpAdapterHost,
    private readonly options: AuthwardModuleOptions,
  ) {}

  // Mounted on the HTTP adapter and not with `forRoutes`, which would add the global prefix.
  // It works the same on Express and Fastify.
  configure(): void {
    this.host.httpAdapter?.use(routesOf(this.options))
  }
}
// Parameter decorators called by hand, so the build needs no decorator settings.
Inject(HttpAdapterHost)(AuthwardRoutes, undefined, 0)
Inject(OPTIONS)(AuthwardRoutes, undefined, 1)

const authProvider: Provider = {
  provide: AUTHWARD,
  useFactory: (options: AuthwardModuleOptions) => options.auth,
  inject: [OPTIONS],
}

/**
 * Serves Authward routes in a NestJS app on Express or Fastify, and makes the instance
 * injectable as `AUTHWARD`.
 * @example
 * imports: [AuthwardModule.forRoot({ auth })]
 */
// biome-ignore lint/complexity/noStaticOnlyClass: NestJS modules use the static forRoot convention
export class AuthwardModule {
  /** Adds an instance you already made. */
  static forRoot(options: AuthwardModuleOptions): DynamicModule {
    return {
      module: AuthwardRoutes,
      global: true,
      providers: [{ provide: OPTIONS, useValue: options }, authProvider],
      exports: [AUTHWARD],
    }
  }

  /**
   * Makes the instance with other providers, such as a database connection.
   * @example
   * AuthwardModule.forRootAsync({
   *   imports: [DatabaseModule],
   *   inject: [Database],
   *   useFactory: (db: Database) => ({ auth: makeAuth(db) }),
   * })
   */
  static forRootAsync(options: AuthwardModuleAsyncOptions): DynamicModule {
    return {
      module: AuthwardRoutes,
      global: true,
      imports: options.imports ?? [],
      providers: [
        {
          provide: OPTIONS,
          useFactory: options.useFactory as (...args: unknown[]) => unknown,
          inject: options.inject ?? [],
        },
        authProvider,
      ],
      exports: [AUTHWARD],
    }
  }
}
