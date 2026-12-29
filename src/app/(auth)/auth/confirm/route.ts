import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'

// Landing point of the password recovery email: trades the one-time code for a session,
// then sends the user to set a new password.
export async function GET(request: Request) {
  const url = new URL(request.url)
  const code = url.searchParams.get('code')

  // Redirect to the host the browser used: the session cookies are set for that host,
  // and Next's dev server rewrites request.url to localhost.
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
  const proto = request.headers.get('x-forwarded-proto') ?? url.protocol.replace(':', '')
  const base = host ? `${proto}://${host}` : url.origin

  if (code) {
    const supabase = await createClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      return NextResponse.redirect(`${base}/auth/reset-password`)
    }
    console.error('[Auth] Recovery code exchange failed:', error.message)
  }

  return NextResponse.redirect(`${base}/auth/forgot-password?error=link`)
}
