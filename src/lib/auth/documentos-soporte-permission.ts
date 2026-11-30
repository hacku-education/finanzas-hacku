/**
 * Lógica pura del permiso de Documentos Soporte (sin dependencias de servidor,
 * para poder usarla en tests y en componentes).
 */

export const DS_PERMISSION_KEY = 'puede_documentos_soporte'

export const DS_NO_ACCESS_MESSAGE = 'No tienes acceso a Documentos Soporte'

/** true solo si `app_metadata.puede_documentos_soporte === true` (booleano estricto). */
export function userCanUseDocumentosSoporte(
  user: { app_metadata?: Record<string, unknown> | null } | null | undefined
): boolean {
  return user?.app_metadata?.[DS_PERMISSION_KEY] === true
}
