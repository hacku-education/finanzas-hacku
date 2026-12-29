import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'

// Landing point of the password recovery email: trades the one-time code for a session,
// then sends the user to set a new password.
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')

  if (code) {
    const supabase = await createClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      return NextResponse.redirect(`${origin}/auth/reset-password`)
    }
    console.error('[Auth] Recovery code exchange failed:', error.message)
  }

  return NextResponse.redirect(`${origin}/auth/forgot-password?error=link`)
}
