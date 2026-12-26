# @authward/nestjs

`@authward/nestjs` is a NestJS module that serves Authward's routes and guards your controllers,
GraphQL resolvers and Socket.IO gateways, on Express or Fastify.

## Install

You need Node.js 22.18 or later and NestJS 11 or 12 (`@nestjs/common` and `@nestjs/core`). The
[compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/nestjs @authward/core
# or
npm install @authward/nestjs @authward/core
```

## Quick start

`./auth` is the file that exports `auth`, your Authward instance. If you don't have one yet, start
with the [`@authward/core` quick
start](https://github.com/MoElsherbiny/Authward/blob/main/packages/core/README.md#quick-start).

```ts
// app.module.ts
import { Controller, Get, Module, UseGuards } from '@nestjs/common'
import { AuthwardModule, CurrentUser, SessionGuard } from '@authward/nestjs'
import { auth } from './auth'

@Controller('me')
export class MeController {
  @Get()
  @UseGuards(SessionGuard)
  me(@CurrentUser() user: typeof auth.$Infer.User) {
    return user
  }
}

@Module({ imports: [AuthwardModule.forRoot({ auth })], controllers: [MeController] })
export class AppModule {}
```

`GET /me` answers `401` until you sign in through `/api/auth`.

## What's included

- `AuthwardModule.forRoot({ auth })` and `forRootAsync({ imports, inject, useFactory })`: serve the
  Authward routes on Express or Fastify, whatever the global prefix, and make the instance
  injectable via the `AUTHWARD` token.
- `SessionGuard`: sets `request.user` and `request.session` or answers `401`. Use it on routes, or
  on the whole app with `APP_GUARD`. Works for controllers, GraphQL resolvers and Socket.IO
  gateways.
- `@Public()`: opens a route when the guard covers the app.
- `@CurrentUser()` and `@CurrentSession()`: the user and session in a handler, or one of their
  fields.
- `createSessionGuard(auth)`: the same guard without dependency injection.

## Production notes

- Set `AUTH_SECRET` (at least 32 random characters) and an `https://` `baseURL` in production.
- Pass `trustProxy: true` in `AuthwardModule.forRoot({ auth, trustProxy: true })` only behind a
  reverse proxy you control.
- Configure `advanced.ipAddressHeaders` in `createAuth` when behind a proxy or CDN so rate limits
  apply per visitor.

## Documentation

- [NestJS](https://authward.buildwithsherbo.com/docs/integrations/nestjs)
- [NestJS reference](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/integrations.md#nestjs-authwardnestjs)
- [Example app](https://github.com/MoElsherbiny/Authward/tree/main/examples/nestjs-app)
- [All Authward docs](https://authward.buildwithsherbo.com/docs)
- [Contributing](https://github.com/MoElsherbiny/Authward/blob/main/CONTRIBUTING.md)

## License

MIT
