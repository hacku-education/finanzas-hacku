'use client'

import { Suspense, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Loader2 } from 'lucide-react'

function ForgotPasswordForm() {
  const searchParams = useSearchParams()
  const linkExpired = searchParams.get('error') === 'link'
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const [loading, setLoading] = useState(false)
  const supabase = createClient()

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError(null)

    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth/confirm`,
    })

    setLoading(false)

    // Unknown emails also succeed on Supabase's side, so the message never reveals who has an account.
    if (error) {
      setError(
        error.status === 429
          ? 'Hiciste muchos intentos. Espera unos minutos y vuelve a intentarlo.'
          : 'No pudimos enviar el correo. Intenta de nuevo en unos minutos.'
      )
      return
    }

    setSent(true)
  }

  return (
    <Card className="shadow-lg">
      <CardHeader className="space-y-1 text-center">
        <div className="text-3xl font-bold text-slate-900 mb-1">hackÜ</div>
        <CardTitle className="text-xl">Recupera tu contraseña</CardTitle>
        <CardDescription>
          Te enviamos un enlace a tu correo para crear una contraseña nueva
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {sent ? (
          <Alert>
            <AlertDescription>
              Si <strong>{email}</strong> tiene cuenta, en unos minutos te llega un correo con el
              enlace. Ábrelo en este mismo navegador. Revisa también la carpeta de spam.
            </AlertDescription>
          </Alert>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {linkExpired && !error && (
              <Alert variant="destructive">
                <AlertDescription>
                  El enlace venció o ya se usó. Pide uno nuevo y ábrelo en este mismo navegador.
                </AlertDescription>
              </Alert>
            )}
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                placeholder="tu@hacku.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
              />
            </div>
            <Button type="submit" className="w-full" disabled={loading}>
              {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Enviar enlace
            </Button>
          </form>
        )}
        <div className="text-center text-sm">
          <Link
            href="/login"
            className="text-slate-600 underline-offset-4 hover:text-slate-900 hover:underline"
          >
            Volver a iniciar sesión
          </Link>
        </div>
      </CardContent>
    </Card>
  )
}

export default function ForgotPasswordPage() {
  return (
    <Suspense>
      <ForgotPasswordForm />
    </Suspense>
  )
}
