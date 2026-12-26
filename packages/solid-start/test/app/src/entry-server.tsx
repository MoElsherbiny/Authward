import { createHandler, StartServer } from '@solidjs/start/server'

export default createHandler(() => (
  <StartServer document={(props) => <html lang="en">{props.children}</html>} />
))
