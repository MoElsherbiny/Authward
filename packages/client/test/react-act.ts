import * as React from 'react'

type Act = (work: () => Promise<void>) => Promise<void>

/** React's `act`. React 18, the oldest the client allows, has it in `react-dom/test-utils`. */
export const act: Act =
  'act' in React
    ? (React.act as Act)
    : ((await import('react-dom/test-utils')) as unknown as { act: Act }).act
