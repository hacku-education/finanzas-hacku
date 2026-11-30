/**
 * Permiso para la sección de Documentos Soporte (DS).
 *
 * Se guarda en `app_metadata.puede_documentos_soporte` del usuario de Supabase.
 * `app_metadata` solo se modifica con service role / SQL, así que el usuario no
 * puede otorgárselo desde el navegador. Ver migración 051 y
 * specs/004-automatizacion-facturas-compra/plan.md (ADR-10).
 *
 * La lógica pura vive en `documentos-soporte-permission.ts` (testeable);
 * este módulo agrega la consulta al usuario autenticado.
 */
import type { User } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'
import { DS_NO_ACCESS_MESSAGE, userCanUseDocumentosSoporte } from './documentos-soporte-permission'

export { DS_PERMISSION_KEY, DS_NO_ACCESS_MESSAGE, userCanUseDocumentosSoporte } from './documentos-soporte-permission'

/**
 * ¿El usuario autenticado puede usar Documentos Soporte?
 * Usa `auth.getUser()` (consulta al servidor de Auth), así que refleja un cambio
 * del permiso de inmediato, sin esperar a que se refresque el token.
 */
export async function canUseDocumentosSoporte(): Promise<boolean> {
  const supabase = await createClient()
  const { data } = await supabase.auth.getUser()
  return userCanUseDocumentosSoporte(data.user)
}

/**
 * Exige el permiso al inicio de cada server action de la sección.
 * Devuelve el usuario o lanza `Error(DS_NO_ACCESS_MESSAGE)`.
 */
export async function requireDocumentosSoportePermission(): Promise<User> {
  const supabase = await createClient()
  const { data } = await supabase.auth.getUser()
  if (!data.user || !userCanUseDocumentosSoporte(data.user)) {
    throw new Error(DS_NO_ACCESS_MESSAGE)
  }
  return data.user
}
