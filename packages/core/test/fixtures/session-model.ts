import { coreSchema, type ModelDefinition } from '../../src/domain/schema'

/** The built-in session model, for tests that build a session store by hand. */
export const sessionModel: ModelDefinition = coreSchema.session ?? { modelName: '', fields: {} }
