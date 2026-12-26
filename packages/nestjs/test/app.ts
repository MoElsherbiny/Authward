import 'reflect-metadata'
import type { DynamicModule, Provider, Type } from '@nestjs/common'
import { Controller, Get, Module } from '@nestjs/common'

/** Decorators applied by hand, so the tests need no decorator compiler settings. */
export function route(
  target: Type,
  method: string,
  path: string,
  options: { params?: ParameterDecorator[]; marks?: MethodDecorator[] } = {},
): void {
  const proto = target.prototype as object
  const descriptor = Object.getOwnPropertyDescriptor(proto, method) as PropertyDescriptor
  Get(path)(proto, method, descriptor)
  for (const mark of options.marks ?? []) mark(proto, method, descriptor)
  for (const [index, param] of (options.params ?? []).entries()) param(proto, method, index)
}

/** An app module with these imports, controllers and providers. */
export function appModule(
  imports: (DynamicModule | Type)[],
  controllers: Type[],
  providers: Provider[] = [],
): Type {
  class AppModule {}
  for (const controller of controllers) Controller()(controller)
  Module({ imports, controllers, providers })(AppModule)
  return AppModule
}
