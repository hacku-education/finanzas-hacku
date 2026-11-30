import { ReviewError } from './errors'
import type { ExtractedReceipt, MatchedProvider, ProviderLike, VendorRuleLike } from './types'

/** Umbral mínimo de similitud de nombre (igual que el Worker). */
export const MATCH_MIN = 0.88

/** Minúsculas, sin tildes, solo [a-z0-9 ] y espacios colapsados. */
export function norm(s: string | null | undefined): string {
  return (s ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Similitud 0..1 basada en distancia de Levenshtein. */
export function similarity(a: string, b: string): number {
  if (a === b) return 1
  if (!a || !b) return 0
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = cur
  }
  return 1 - prev[b.length] / Math.max(a.length, b.length)
}

function normTaxId(v: string | number | null | undefined): string {
  return String(v ?? '').replace(/\W/g, '').toLowerCase()
}

/**
 * Resuelve el proveedor de Alegra para un recibo, en orden:
 *  1. alias de una regla activa contenido en el nombre del proveedor del recibo
 *     (si varios coinciden, gana el más largo; empate entre proveedores distintos → needs_review);
 *  2. identificación fiscal exacta, si hay una sola coincidencia;
 *  3. nombre: contención en cualquier sentido = 1, si no Levenshtein ≥ MATCH_MIN.
 *
 * Sin candidato → ReviewError needs_provider. Empate en el primer puesto → needs_review.
 * Si el proveedor tiene una regla activa asociada, se devuelve su id en `ruleId`.
 */
export function matchProvider(
  providers: ProviderLike[],
  data: Pick<ExtractedReceipt, 'vendor_name' | 'vendor_tax_id'>,
  rules: VendorRuleLike[] = []
): MatchedProvider {
  const activeRules = rules.filter((r) => r.activo !== false)
  const vendor = norm(data.vendor_name)
  const providerName = (id: string) => providers.find((p) => String(p.id) === id)?.name

  // 1. Alias: gana el más largo; si el más largo apunta a proveedores distintos, se revisa.
  let bestLen = 0
  let bestRules: VendorRuleLike[] = []
  for (const rule of activeRules) {
    for (const alias of rule.aliases ?? []) {
      const a = norm(alias)
      if (!a || !vendor.includes(a)) continue
      if (a.length > bestLen) {
        bestLen = a.length
        bestRules = [rule]
      } else if (a.length === bestLen && !bestRules.includes(rule)) {
        bestRules.push(rule)
      }
    }
  }
  if (bestRules.length) {
    const providerIds = new Set(bestRules.map((r) => String(r.alegra_proveedor_id)))
    if (providerIds.size > 1) {
      throw new ReviewError(
        `'${data.vendor_name}' coincide con alias de varias reglas (${bestRules.map((r) => r.nombre).join(', ')}); ajustar los aliases`
      )
    }
    const rule = bestRules[0]
    const id = String(rule.alegra_proveedor_id)
    return { id, name: providerName(id) ?? rule.nombre, ruleId: rule.id, via: 'alias' }
  }

  const ruleFor = (id: string) => activeRules.find((r) => String(r.alegra_proveedor_id) === id)?.id ?? null

  // 2. Identificación fiscal
  const taxId = normTaxId(data.vendor_tax_id)
  if (taxId) {
    const hits = providers.filter((p) => normTaxId(p.identification) === taxId)
    if (hits.length === 1) {
      const id = String(hits[0].id)
      return { id, name: hits[0].name, ruleId: ruleFor(id), via: 'identificacion' }
    }
  }

  // 3. Nombre
  const scored = providers
    .map((p) => {
      const n = norm(p.name)
      const score = vendor && n && (vendor.includes(n) || n.includes(vendor)) ? 1 : similarity(vendor, n)
      return { p, score }
    })
    .sort((a, b) => b.score - a.score)

  if (!scored.length || scored[0].score < MATCH_MIN) {
    throw new ReviewError(
      `'${data.vendor_name}' no existe en Alegra; crearlo o agregar un alias`,
      'needs_provider'
    )
  }
  if (scored[1] && scored[1].score === scored[0].score) {
    throw new ReviewError(
      `'${data.vendor_name}' coincide con varios proveedores (${scored[0].p.name}, ${scored[1].p.name})`
    )
  }
  const id = String(scored[0].p.id)
  return { id, name: scored[0].p.name, ruleId: ruleFor(id), via: 'nombre' }
}
