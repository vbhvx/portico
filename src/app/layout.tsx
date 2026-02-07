import type { Metadata, Viewport } from 'next'
import { cookies } from 'next/headers'
import { GeistSans } from 'geist/font/sans'
import { GeistMono } from 'geist/font/mono'
import './globals.css'

export const metadata: Metadata = {
  metadataBase: new URL(process.env.APP_URL ?? 'http://localhost:3000'),
  title: { default: 'Portico: one front door for your APIs', template: '%s | Portico' },
  description: 'Portico authenticates API keys and tokens, checks scopes, enforces rate limits and quotas, and routes traffic to your services. Every refusal says why.',
}
export const viewport: Viewport = { themeColor: [{ media: '(prefers-color-scheme: light)', color: '#f4f1e9' }, { media: '(prefers-color-scheme: dark)', color: '#0d141d' }] }

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const theme = (await cookies()).get('portico_theme')?.value
  return (
    <html lang="en" data-theme={theme === 'light' || theme === 'dark' ? theme : undefined} className={`${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning>
      <body className="min-h-dvh antialiased">
        <a href="#main" className="skip-link">Skip to content</a>
        {children}
      </body>
    </html>
  )
}
