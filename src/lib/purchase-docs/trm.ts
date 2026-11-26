import { ReviewError } from './errors'
import type { OfficialTrm, TrmResolution } from './types'

/**
 * TRM a usar en el DS (ADR-8):
 * - COP → 1 (sin conversión).
 * - USD → TRM manual si el usuario la digitó; si no, la TRM oficial vigente en la fecha del recibo.
 *   Sin ninguna → needs_review.
 * - Otra moneda → needs_review (fuera de alcance en esta etapa).
 * Nunca se usan tasas de mercado ni valores por defecto.
 */
export function resolveTrm(params: {
  moneda: string | null | undefined
  fecha: string
  official: OfficialTrm | null
  manual?: number | null
}): TrmResolution {
  const moneda = (params.moneda ?? '').trim().toUpperCase()
  if (!moneda) throw new ReviewError('el recibo no indica la moneda: corrígela antes de generar')

  if (moneda === 'COP') {
    return { rate: 1, fuente: null, vigenciaDesde: null, vigenciaHasta: null }
  }
  if (moneda !== 'USD') {
    throw new ReviewError(`moneda ${moneda} sin TRM automática: solo se soportan COP y USD`)
  }

  if (params.manual != null) {
    if (!(params.manual > 0)) throw new ReviewError(`TRM manual inválida (${params.manual})`)
    return { rate: params.manual, fuente: 'manual', vigenciaDesde: null, vigenciaHasta: null }
  }

  if (!params.official) {
    throw new ReviewError(`sin TRM oficial para el ${params.fecha}; digitar la TRM manualmente`)
  }
  return {
    rate: params.official.valor,
    fuente: 'superfinanciera',
    vigenciaDesde: params.official.vigencia_desde,
    vigenciaHasta: params.official.vigencia_hasta,
  }
}
