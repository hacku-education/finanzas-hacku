import { isIsoDate } from './validate'
import type { OfficialTrm } from './types'

/**
 * TRM oficial de la Superfinanciera publicada en datos.gov.co (dataset 32sa-8pi3).
 * Cada fila tiene una vigencia (vigenciadesde..vigenciahasta) que cubre fines de semana
 * y festivos, así que la fecha del recibo siempre cae en una fila.
 *
 * La caché (tabla `official_trm_rates`) se inyecta para mantener este módulo sin
 * dependencias de Supabase; el adaptador vive en el servidor.
 */

export const TRM_API_URL = 'https://www.datos.gov.co/resource/32sa-8pi3.json'

export interface OfficialTrmCache {
  /** Fila cuya vigencia cubre la fecha, o null. */
  find(fecha: string): Promise<OfficialTrm | null>
  save(row: OfficialTrm): Promise<void>
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

/**
 * Consulta la API pública. Devuelve null si no hay fila para la fecha.
 * Lanza Error (fallo técnico → estado `error`) si la API falla o responde algo inválido.
 */
export async function fetchOfficialTrm(fecha: string, fetchImpl: FetchLike = fetch): Promise<OfficialTrm | null> {
  if (!isIsoDate(fecha)) throw new Error(`fecha inválida para TRM: '${fecha}'`)

  const url = new URL(TRM_API_URL)
  url.searchParams.set('$where', `vigenciadesde<='${fecha}T00:00:00' AND vigenciahasta>='${fecha}T00:00:00'`)
  url.searchParams.set('$limit', '1')

  let res: Response
  try {
    res = await fetchImpl(url.toString(), { headers: { Accept: 'application/json' } })
  } catch (e) {
    throw new Error(`TRM oficial no disponible: ${(e as Error).message}`)
  }
  if (!res.ok) throw new Error(`TRM oficial no disponible (HTTP ${res.status})`)

  const rows = (await res.json()) as Array<{ valor?: string; vigenciadesde?: string; vigenciahasta?: string }>
  if (!Array.isArray(rows)) throw new Error('TRM oficial: respuesta inesperada de datos.gov.co')
  if (!rows.length) return null

  const row = rows[0]
  const valor = Number(row.valor)
  const desde = (row.vigenciadesde ?? '').slice(0, 10)
  const hasta = (row.vigenciahasta ?? '').slice(0, 10)
  if (!(valor > 0) || !isIsoDate(desde) || !isIsoDate(hasta)) {
    throw new Error(`TRM oficial: fila inválida (${JSON.stringify(row)})`)
  }
  return { valor, vigencia_desde: desde, vigencia_hasta: hasta }
}

/**
 * TRM oficial para una fecha: primero la caché; si no está, la API (y se guarda).
 * Un fallo al guardar en caché no impide usar la tasa obtenida.
 */
export async function getOfficialTrm(
  fecha: string,
  cache: OfficialTrmCache,
  fetchImpl: FetchLike = fetch
): Promise<OfficialTrm | null> {
  const cached = await cache.find(fecha)
  if (cached) return cached

  const fresh = await fetchOfficialTrm(fecha, fetchImpl)
  if (fresh) {
    try {
      await cache.save(fresh)
    } catch (e) {
      console.warn('[TRM oficial] no se pudo guardar en caché:', (e as Error).message)
    }
  }
  return fresh
}
