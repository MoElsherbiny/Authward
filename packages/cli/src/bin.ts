#!/usr/bin/env node
import { run } from './run'
import { terminalIo } from './terminal'

process.exitCode = await run(process.argv.slice(2), terminalIo())
