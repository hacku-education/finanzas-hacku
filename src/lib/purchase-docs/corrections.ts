import type { ExtractedReceipt, ReceiptCorrections } from './types'

const norm = (v: unknown) => (v === undefined || v === '' ? null : v)

/**
 * Deja solo las correcciones que difieren de lo extraído por la IA, para que
 * `datos_corregidos` refleje exactamente lo que cambió la persona.
 * `trm_manual` se conserva si tiene valor (no existe en lo extraído).
 */
export function diffCorrections(
  extracted: ExtractedReceipt,
  input: ReceiptCorrections
): ReceiptCorrections | null {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined) continue
    if (key === 'trm_manual') {
      if (value != null) out[key] = value
      continue
    }
    const original = (extracted as unknown as Record<string, unknown>)[key]
    if (norm(value) !== norm(original)) out[key] = value
  }
  return Object.keys(out).length ? (out as ReceiptCorrections) : null
}
