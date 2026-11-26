/**
 * Interpretación de la respuesta de Alegra al sellar un DS ante la DIAN
 * (igual que `stamp` del Worker): solo STAMPED_AND_ACCEPTED cuenta como sellado.
 */
export const STAMPED_AND_ACCEPTED = 'STAMPED_AND_ACCEPTED'

export interface StampOutcome {
  stamped: boolean
  legalStatus: string
  mensaje: string
}

export function interpretStampResponse(
  res: { stamp?: { legalStatus?: string | null } | null } | null | undefined,
  dsNumero: string | null
): StampOutcome {
  const legalStatus = res?.stamp?.legalStatus || 'SIN_SELLO'
  const stamped = legalStatus === STAMPED_AND_ACCEPTED
  const ds = dsNumero ?? 'DS'
  return {
    stamped,
    legalStatus,
    mensaje: stamped ? `${ds} sellado y aceptado por la DIAN` : `sello no aceptado: ${legalStatus}`,
  }
}
