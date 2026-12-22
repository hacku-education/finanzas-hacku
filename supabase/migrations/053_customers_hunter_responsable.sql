-- Migration 053: Hunter responsible for the customer
--
-- Spec 007-campos-cobranza-clientes.
--
-- customers.hunter_responsable: name of the Hunter (vendedores.rol = 'Hunter')
-- who brought the customer, synced to the "Hunter Responsable" column of the
-- Customer List sheet. Free text like kam_responsable (same convention).
--
-- Additive and nullable: existing rows don't change. Idempotent.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'customers' AND column_name = 'hunter_responsable') THEN
    ALTER TABLE public.customers ADD COLUMN hunter_responsable text;
  END IF;
END $$;
