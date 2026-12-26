import '@fontsource-variable/cairo'
import type { ReactNode } from 'react'

export const metadata = { title: 'Authward with Next.js' }

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: '"Cairo Variable", system-ui, sans-serif' }}>
        {children}
      </body>
    </html>
  )
}
