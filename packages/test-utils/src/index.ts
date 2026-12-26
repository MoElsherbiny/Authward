/**
 * @authward/test-utils: the shared adapter and integration test suites. Every
 * adapter and every framework integration, first-party or community, must pass them.
 * @packageDocumentation
 */

export { type AdapterSuiteOptions, runAdapterSuite, type SuiteContext } from './adapter-suite'
export { type IntegrationSuiteOptions, runIntegrationSuite } from './integration-suite'
export {
  runSecondaryStorageSuite,
  type SecondaryStorageSuiteOptions,
} from './secondary-storage-suite'
export { cookiesOf, forwardTo, type IntegrationApp } from './suite-client'
export { type SuiteEcho, type SuiteEndpoints, suitePlugin } from './suite-plugin'
export { ITEM, item, suiteItemSchema, suiteSetup, suiteTables } from './suite-schema'
export { withoutDatabase } from './without-database'
