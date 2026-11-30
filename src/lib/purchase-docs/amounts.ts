/**
 * Interpreta importes escritos a mano, en formato colombiano o internacional:
 *   "1.234,56" → 1234.56   "1,234.56" → 1234.56   "4123,45" → 4123.45   "4123.45" → 4123.45
 *   "1.234.567" → 1234567  "1,234,567" → 1234567  "120" → 120
 * Los casos ambiguos se rechazan en lugar de adivinar:
 *   "4.123" / "4,123" (¿4123 o 4,123?) y separadores mal agrupados ("1.23.4").
 */
export type ParsedAmount = { ok: true; value: number | null } | { ok: false; error: string }

const AMBIGUOUS =
  'importe ambiguo: usa coma para los decimales (4123,45) o escribe el número sin separador de miles'

export function parseLocaleAmount(input: string): ParsedAmount {
  const raw = input.replace(/[\s$]/g, '').replace(/^(COP|USD|EUR)/i, '').replace(/(COP|USD|EUR)$/i, '')
  if (!raw) return { ok: true, value: null }
  if (!/^-?[\d.,]+$/.test(raw)) return { ok: false, error: 'importe inválido: solo números, punto y coma' }

  const negative = raw.startsWith('-')
  const s = negative ? raw.slice(1) : raw
  const dots = (s.match(/\./g) ?? []).length
  const commas = (s.match(/,/g) ?? []).length
  const groupedThousands = (sep: '.' | ',') =>
    new RegExp(`^\\d{1,3}(\\${sep}\\d{3})+$`).test(s)

  let normalized: string
  if (dots && commas) {
    // El último separador es el decimal; el otro, de miles.
    const decimal = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ','
    const thousands = decimal === '.' ? ',' : '.'
    const [intPart, decPart, ...rest] = s.split(decimal)
    if (rest.length || !/^\d{1,3}(\d{3})*$/.test(intPart.split(thousands).join('')) ||
        !new RegExp(`^\\d{1,3}(\\${thousands}\\d{3})*$`).test(intPart) || !/^\d+$/.test(decPart)) {
      return { ok: false, error: 'importe inválido: revisa los separadores' }
    }
    normalized = `${intPart.split(thousands).join('')}.${decPart}`
  } else if (dots || commas) {
    const sep = dots ? '.' : ','
    const count = dots || commas
    if (count > 1) {
      if (!groupedThousands(sep)) return { ok: false, error: 'importe inválido: revisa los separadores' }
      normalized = s.split(sep).join('')
    } else {
      const [intPart, decPart] = s.split(sep)
      if (!intPart || !decPart) return { ok: false, error: 'importe inválido: revisa los separadores' }
      if (decPart.length === 3) return { ok: false, error: AMBIGUOUS }
      normalized = `${intPart}.${decPart}`
    }
  } else {
    normalized = s
  }

  const value = Number(normalized)
  if (!Number.isFinite(value)) return { ok: false, error: 'importe inválido' }
  return { ok: true, value: negative ? -value : value }
}
