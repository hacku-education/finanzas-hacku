-- Migration 052: Contacto de cobranza + correo de factura en solicitudes
--
-- Spec 005-contacto-cobranza-clientes.
--
-- customers.contacto_cobranza_*: nombre completo, correo y celular de la
-- persona a quien se le cobra. Obligatorios en la validación de usuario
-- (UI + server action), no con NOT NULL: hay ~1.000 clientes existentes sin
-- estos datos y el botón "Sincronizar Alegra" (syncAlegraCustomers) inserta
-- clientes sin pasar por esa validación.
--
-- customers.modelo_sync_error: último error al sincronizar con la hoja
-- "Customer List" del modelo financiero (NULL si ok / nunca sincronizado).
--
-- alegra_invoice_requests.correo_factura: correo de factura electrónica
-- usado en esa solicitud (precargado y editable en el formulario).
--
-- Columnas aditivas y nullable: los registros existentes no cambian.
-- Idempotente (DO $$ IF NOT EXISTS $$).

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'customers' AND column_name = 'contacto_cobranza_nombre') THEN
    ALTER TABLE public.customers ADD COLUMN contacto_cobranza_nombre text;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'customers' AND column_name = 'contacto_cobranza_email') THEN
    ALTER TABLE public.customers ADD COLUMN contacto_cobranza_email text;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'customers' AND column_name = 'contacto_cobranza_celular') THEN
    ALTER TABLE public.customers ADD COLUMN contacto_cobranza_celular text;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'customers' AND column_name = 'modelo_sync_error') THEN
    ALTER TABLE public.customers ADD COLUMN modelo_sync_error text;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'alegra_invoice_requests' AND column_name = 'correo_factura') THEN
    ALTER TABLE public.alegra_invoice_requests ADD COLUMN correo_factura text;
  END IF;
END $$;
