import type * as Lib from '../src'

/**
 * The screens as ng-packagr built them. Tests run against the real package output, because
 * only the Angular compiler wires up signal inputs; the runtime links the partial build.
 */
const BUILT = '../dist/fesm2022/authward-angular-ui.mjs'
export const ui: typeof Lib = await import(/* @vite-ignore */ BUILT)
