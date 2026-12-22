import { z } from 'zod'

export const customerSchema = z.object({
  nombre_cliente: z.string().min(1, 'Nombre requerido'),
  sociedad_cliente: z.string().optional().nullable(),
  pais: z.string().optional().nullable(),
  ciudad: z.string().optional().nullable(),
  industria: z.string().optional().nullable(),
  kam_responsable: z.string().optional().nullable(),
  plan_actual: z.string().optional().nullable(),
  tiene_factoraje: z.boolean(),
  comentarios_factoraje: z.string().optional().nullable(),
  // Fiscal data (mandatory only for hackÜ SAS -> created in Alegra; visible
  // and optional for other sociedades — spec 005)
  email: z.string().optional().nullable(),
  tipo_identificacion: z.string().optional().nullable(),
  numero_identificacion: z.string().optional().nullable(),
  dv: z.string().optional().nullable(),
  tipo_persona: z.string().optional().nullable(),
  regimen: z.string().optional().nullable(),
  direccion: z.string().optional().nullable(),
  departamento: z.string().optional().nullable(),
  // Collections contact: mandatory for every sociedad (spec 005, FR-001/002).
  // Required + format are checked together on submit with
  // validateCollectionsContact (src/lib/customer-contact.ts), so every field
  // error shows at once instead of "Requerido" first and format later.
  contacto_cobranza_nombre: z.string().optional().nullable(),
  contacto_cobranza_email: z.string().optional().nullable(),
  contacto_cobranza_celular: z.string().optional().nullable(),
  // Billing terms (spec 007). Payment days are validated on submit with
  // validateDiasPago (src/lib/customer-billing-terms.ts), like the contact.
  hunter_responsable: z.string().optional().nullable(),
  dias_pago: z.union([z.number(), z.string()]).optional().nullable(),
})
// Fiscal data is validated on submit with validateFiscal/mustRequireFiscal
// (src/lib/alegra-fiscal.ts): it depends on whether it's a create or an edit.

export type CustomerFormData = z.infer<typeof customerSchema>
