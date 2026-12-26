import 'reflect-metadata'
import { AuthwardModule } from '@authward/nestjs'
import { fromNodeHeaders, type NodeRequest } from '@authward/node'
import { Controller, Get, Module, Req, Res } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import type { Response } from 'express'
import { auth, greeting, port, signInPage } from './auth.ts'

// Decorators are applied as plain calls, so Node.js runs this file without a build.
// In a NestJS project, write them as @Controller(), @Get() and @Req() as usual.
class PagesController {
  async home(request: NodeRequest, response: Response): Promise<void> {
    const page = await greeting(fromNodeHeaders(request.headers))
    if (page) response.send(page)
    else response.redirect('/sign-in')
  }
  signIn(): string {
    return signInPage
  }
}
const proto = PagesController.prototype
const home = Object.getOwnPropertyDescriptor(proto, 'home') as PropertyDescriptor
const signIn = Object.getOwnPropertyDescriptor(proto, 'signIn') as PropertyDescriptor
Get()(proto, 'home', home)
Req()(proto, 'home', 0)
Res()(proto, 'home', 1)
Get('sign-in')(proto, 'signIn', signIn)
Controller()(PagesController)

class AppModule {}
Module({ imports: [AuthwardModule.forRoot({ auth })], controllers: [PagesController] })(AppModule)

const app = await NestFactory.create(AppModule, { logger: ['error'] })
await app.listen(port, '127.0.0.1')
console.log(`NestJS example on http://localhost:${port}`)
