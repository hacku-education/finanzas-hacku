import { z } from 'zod'

const optionalText = z.string().trim().nullable().optional()
const optionalAmount = z.number().finite().min(0).nullable().optional()

/** Correcciones manuales de un recibo (se guardan en `datos_corregidos`). */
export const receiptCorrectionsSchema = z.object({
  vendor_name: z.string().trim().min(1, 'El proveedor es requerido').optional(),
  vendor_tax_id: optionalText,
  vendor_country: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{2}$/, 'País: usa el código de 2 letras (IE, US…)')
    .nullable()
    .optional()
    .or(z.literal('').transform(() => null)),
  card_shown: z.boolean().optional(),
  card_type: z.enum(['credit', 'debit', 'unknown']).optional(),
  card_last4: z
    .string()
    .trim()
    .regex(/^\d{4}$/, 'Tarjeta: deben ser 4 dígitos')
    .nullable()
    .optional()
    .or(z.literal('').transform(() => null)),
  receipt_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida')
    .optional(),
  currency: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{3}$/, 'Moneda: código ISO de 3 letras')
    .transform((s) => s.toUpperCase())
    .optional(),
  subtotal: optionalAmount,
  tax_total: optionalAmount,
  total: z.number().finite().positive('El total debe ser mayor que 0').optional(),
  description: optionalText,
  reference: optionalText,
  trm_manual: z.number().finite().positive('La TRM manual debe ser mayor que 0').nullable().optional(),
})

export type ReceiptCorrectionsInput = z.input<typeof receiptCorrectionsSchema>

export const foreignProviderSchema = z.object({
  name: z.string().trim().min(1, 'El nombre es requerido'),
  identificationType: z.enum(['FOREIGN_NIT', 'DIE', 'PP']),
  identificationNumber: z.string().trim().min(3, 'La identificación es requerida'),
  country: z.string().trim().min(2, 'El país es requerido'),
  city: z.string().trim().nullable().optional(),
  address: z.string().trim().nullable().optional(),
  email: z.string().trim().email('Email inválido').nullable().optional().or(z.literal('').transform(() => null)),
})

export type ForeignProviderFormInput = z.input<typeof foreignProviderSchema>
