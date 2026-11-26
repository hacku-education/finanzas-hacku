import { ShieldAlert } from 'lucide-react'
import { canUseDocumentosSoporte, DS_NO_ACCESS_MESSAGE } from '@/lib/auth/permissions'

// Depende de la sesión del usuario: nunca se pre-renderiza.
export const dynamic = 'force-dynamic'

/**
 * Guard de la sección Documentos Soporte: solo usuarios con
 * app_metadata.puede_documentos_soporte = true (ADR-10).
 * Las server actions validan el permiso de nuevo; esto es solo la capa de UI.
 */
export default async function ComprasAlegraLayout({ children }: { children: React.ReactNode }) {
  if (!(await canUseDocumentosSoporte())) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="max-w-md rounded-lg border bg-white p-8 text-center shadow-sm">
          <ShieldAlert className="mx-auto mb-3 h-10 w-10 text-amber-500" />
          <h1 className="text-lg font-semibold text-slate-900">{DS_NO_ACCESS_MESSAGE}</h1>
          <p className="mt-2 text-sm text-slate-500">
            Pide a un administrador que habilite el permiso para tu usuario.
          </p>
        </div>
      </div>
    )
  }
  return <>{children}</>
}
