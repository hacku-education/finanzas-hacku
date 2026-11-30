import { z } from 'zod'
import { EXPENSE_AREAS, EXPENSE_CATEGORIAS, EXPENSE_TIPOS } from '@/lib/constants'

/** Concepto contable (formato Alegra) guardado en vendor_billing_rules.concepto. */
export const conceptLineSchema = z.object({
  kind: z.enum(['items', 'categories']),
  id: z.string().min(1),
  tax: z.array(z.object({ id: z.string().min(1), percentage: z.number().min(0) })),
  nombre: z.string().optional(),
})

export const vendorRuleSchema = z.object({
  nombre: z.string().trim().min(1, 'El nombre es requerido'),
  aliases: z.array(z.string().trim().min(1)).default([]),
  alegra_proveedor_id: z.string().trim().min(1, 'Selecciona el proveedor de Alegra'),
  identificacion_fiscal: z.string().trim().optional().nullable(),
  pais: z.string().trim().optional().nullable(),
  concepto: conceptLineSchema.optional().nullable(),
  tipo_gasto: z.enum(EXPENSE_TIPOS as [string, ...string[]]).optional().nullable(),
  area_gasto: z.enum(EXPENSE_AREAS as [string, ...string[]]).optional().nullable(),
  categoria_gasto: z.enum(EXPENSE_CATEGORIAS as [string, ...string[]]).optional().nullable(),
  activo: z.boolean().default(true),
})

export const paymentCardSchema = z.object({
  ultimos4: z.string().regex(/^\d{4}$/, 'Deben ser exactamente 4 dígitos'),
  alegra_cuenta_id: z.string().trim().min(1, 'Selecciona la cuenta de Alegra'),
  tipo: z.enum(['credit', 'debit']).optional().nullable(),
  descripcion: z.string().trim().optional().nullable(),
  activo: z.boolean().default(true),
})

export type ConceptLineInput = z.infer<typeof conceptLineSchema>
export type VendorRuleInput = z.input<typeof vendorRuleSchema>
export type PaymentCardInput = z.input<typeof paymentCardSchema>
