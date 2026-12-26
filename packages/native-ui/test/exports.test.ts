import { exportsSuite } from '../../../tooling/ui-tests/exports'
import readme from '../README.md?raw'
import * as Kit from '../src'

exportsSuite({ ...Kit }, readme, ['AuthScreen'])
