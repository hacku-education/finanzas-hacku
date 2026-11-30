-- Migration 051: Documentos Soporte (DS) en Alegra para proveedores del exterior
--
-- Spec: specs/004-automatizacion-facturas-compra
--
-- Crea:
--   * purchase_doc_estado            enum de estados del documento
--   * puede_documentos_soporte()     permiso leído de app_metadata del usuario (JWT)
--   * purchase_batches               lote mensual de documentos
--   * vendor_billing_rules           reglas por proveedor (aliases, concepto, clasificación de gasto)
--   * payment_cards                  últimos 4 dígitos → cuenta de Alegra
--   * official_trm_rates             caché de la TRM oficial (Superfinanciera / datos.gov.co)
--   * purchase_documents             un archivo cargado = una fila
--   * purchase_document_events       auditoría de cambios de estado
--   * expense_invoices.documento_soporte_id  vínculo único gasto ↔ documento
--   * bucket de Storage `purchase-documents` (privado)
--   * seed de payment_cards con el cfg:cards del Worker de Cloudflare
--
-- Acceso: solo usuarios con app_metadata.puede_documentos_soporte = true.
-- Para habilitar a un usuario:
--   UPDATE auth.users
--      SET raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"puede_documentos_soporte": true}'
--    WHERE email = '<correo>';
-- (RLS lo refleja cuando el usuario refresca su sesión; las server actions, de inmediato.)
--
-- Idempotente: se puede ejecutar más de una vez.

-- ---------------------------------------------------------------------------
-- 1. Enum de estados
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'purchase_doc_estado') THEN
    CREATE TYPE public.purchase_doc_estado AS ENUM (
      'uploaded',        -- subido, pendiente de extracción
      'extracting',      -- IA en curso
      'needs_review',    -- requiere intervención humana
      'needs_provider',  -- el proveedor no existe en Alegra
      'ready',           -- listo para generar
      'processing',      -- generación en curso (fila reclamada)
      'error',           -- fallo técnico, reintentable
      'created',         -- DS + CE creados en Alegra
      'stamped',         -- sellado y aceptado por la DIAN
      'duplicate',       -- mismo contenido ya cargado
      'not_receipt',     -- no es un recibo
      'manual',          -- sin tarjeta visible: DS manual
      'excluded'         -- excluido por el usuario
    );
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Permiso
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.puede_documentos_soporte()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT coalesce((auth.jwt() -> 'app_metadata' ->> 'puede_documentos_soporte')::boolean, false)
$$;

GRANT EXECUTE ON FUNCTION public.puede_documentos_soporte() TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. Tablas
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.purchase_batches (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sociedad    public.sociedad_enum NOT NULL DEFAULT 'hackÜ SAS',
  periodo     date NOT NULL,              -- primer día del mes
  nombre      text,
  notas       text,
  creado_por  uuid DEFAULT auth.uid(),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT purchase_batches_periodo_primer_dia CHECK (extract(day FROM periodo) = 1),
  CONSTRAINT purchase_batches_sociedad_periodo_key UNIQUE (sociedad, periodo)
);

CREATE TABLE IF NOT EXISTS public.vendor_billing_rules (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre                 text NOT NULL,
  aliases                text[] NOT NULL DEFAULT '{}',
  alegra_proveedor_id    text NOT NULL,
  identificacion_fiscal  text,
  pais                   text,
  concepto               jsonb,   -- { kind: 'items'|'categories', id, tax: [{id, percentage}] } (formato Alegra)
  tipo_gasto             public.expense_tipo,
  area_gasto             public.expense_area,
  categoria_gasto        public.expense_categoria,
  activo                 boolean NOT NULL DEFAULT true,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.payment_cards (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ultimos4          char(4) NOT NULL,
  alegra_cuenta_id  text NOT NULL,
  -- Opcional: si es NULL se deduce del tipo de la cuenta en Alegra (como el Worker).
  tipo              text CHECK (tipo IN ('credit', 'debit')),
  descripcion       text,
  activo            boolean NOT NULL DEFAULT true,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payment_cards_ultimos4_key UNIQUE (ultimos4),
  CONSTRAINT payment_cards_ultimos4_digitos CHECK (ultimos4 ~ '^[0-9]{4}$')
);

CREATE TABLE IF NOT EXISTS public.official_trm_rates (
  vigencia_desde  date PRIMARY KEY,
  vigencia_hasta  date NOT NULL,
  valor           numeric(18, 2) NOT NULL CHECK (valor > 0),
  consultado_en   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT official_trm_rates_vigencia CHECK (vigencia_hasta >= vigencia_desde)
);

CREATE TABLE IF NOT EXISTS public.purchase_documents (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lote_id                  uuid NOT NULL REFERENCES public.purchase_batches(id) ON DELETE RESTRICT,

  -- Archivo
  archivo_ruta             text NOT NULL,
  archivo_nombre           text NOT NULL,
  archivo_tipo             text,
  archivo_tamano_bytes     integer,
  sha256                   text NOT NULL,

  -- Estado
  estado                   public.purchase_doc_estado NOT NULL DEFAULT 'uploaded',
  mensaje                  text,

  -- Extracción (IA cruda) y correcciones manuales (solo campos editados)
  datos_extraidos          jsonb,
  datos_corregidos         jsonb,

  -- Valores resueltos
  regla_proveedor_id       uuid REFERENCES public.vendor_billing_rules(id) ON DELETE SET NULL,
  alegra_proveedor_id      text,
  alegra_proveedor_nombre  text,
  alegra_cuenta_pago_id    text,
  metodo_pago              text CHECK (metodo_pago IN ('credit-card', 'debit-card', 'transfer')),
  tarjeta_ultimos4         text,
  fecha                    date,
  moneda                   text,
  subtotal                 numeric(18, 2),
  impuestos                numeric(18, 2),
  total                    numeric(18, 2),
  trm                      numeric(18, 6),
  trm_fuente               text CHECK (trm_fuente IN ('superfinanciera', 'manual')),
  trm_vigencia_desde       date,
  trm_vigencia_hasta       date,
  total_cop                numeric(18, 2),
  referencia               text,

  -- Alegra
  alegra_payload           jsonb,
  alegra_ds_id             text,
  alegra_ds_numero         text,
  alegra_ce_id             text,
  alegra_ce_numero         text,
  adjunto_ok               boolean,
  estado_dian              text,

  -- Vínculos
  factura_gasto_id         uuid REFERENCES public.expense_invoices(id) ON DELETE SET NULL,
  duplicado_de             uuid REFERENCES public.purchase_documents(id) ON DELETE SET NULL,
  motivo_exclusion         text,

  -- Control de procesamiento
  intentos                 integer NOT NULL DEFAULT 0,
  procesando_desde         timestamptz,
  -- Token del proceso que tiene la fila reclamada (extracción, generación, completar, sellar).
  -- Las escrituras de ese proceso exigen este token; NULL = nadie la tiene.
  reclamo_id               uuid,
  -- Se marca ANTES del POST a Alegra. Si quedó marcado sin alegra_ds_id, el DS pudo crearse
  -- y hay que reconciliar por el marcador [hk:<id>] antes de cualquier nuevo POST.
  alegra_creacion_intentada_en timestamptz,

  -- Auditoría
  creado_por               uuid DEFAULT auth.uid(),
  generado_por             uuid,
  generado_en              timestamptz,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.purchase_document_events (
  id            bigserial PRIMARY KEY,
  -- RESTRICT: la auditoría no se pierde al borrar un documento (además, los documentos no se borran).
  documento_id  uuid NOT NULL REFERENCES public.purchase_documents(id) ON DELETE RESTRICT,
  de            public.purchase_doc_estado,
  a             public.purchase_doc_estado,
  mensaje       text,
  actor         uuid DEFAULT auth.uid(),
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 4. Índices
-- ---------------------------------------------------------------------------
-- Deduplicación global por contenido (los duplicados y excluidos no cuentan).
CREATE UNIQUE INDEX IF NOT EXISTS purchase_documents_sha256_unique
  ON public.purchase_documents (sha256)
  WHERE estado NOT IN ('duplicate', 'excluded');

-- Un DS de Alegra solo puede estar enlazado a un documento.
CREATE UNIQUE INDEX IF NOT EXISTS purchase_documents_alegra_ds_unique
  ON public.purchase_documents (alegra_ds_id)
  WHERE alegra_ds_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS purchase_documents_lote_estado_idx
  ON public.purchase_documents (lote_id, estado);

CREATE INDEX IF NOT EXISTS purchase_document_events_documento_idx
  ON public.purchase_document_events (documento_id, created_at);

CREATE INDEX IF NOT EXISTS official_trm_rates_hasta_idx
  ON public.official_trm_rates (vigencia_hasta);

-- ---------------------------------------------------------------------------
-- 5. updated_at
-- ---------------------------------------------------------------------------
DROP TRIGGER IF EXISTS update_purchase_batches_updated_at ON public.purchase_batches;
CREATE TRIGGER update_purchase_batches_updated_at
  BEFORE UPDATE ON public.purchase_batches
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_vendor_billing_rules_updated_at ON public.vendor_billing_rules;
CREATE TRIGGER update_vendor_billing_rules_updated_at
  BEFORE UPDATE ON public.vendor_billing_rules
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_payment_cards_updated_at ON public.payment_cards;
CREATE TRIGGER update_payment_cards_updated_at
  BEFORE UPDATE ON public.payment_cards
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_purchase_documents_updated_at ON public.purchase_documents;
CREATE TRIGGER update_purchase_documents_updated_at
  BEFORE UPDATE ON public.purchase_documents
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ---------------------------------------------------------------------------
-- 6. RLS
-- ---------------------------------------------------------------------------
ALTER TABLE public.purchase_batches          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendor_billing_rules      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_cards             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.official_trm_rates            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_documents        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_document_events  ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ds_all_purchase_batches" ON public.purchase_batches;
CREATE POLICY "ds_all_purchase_batches" ON public.purchase_batches
  FOR ALL TO authenticated
  USING (public.puede_documentos_soporte()) WITH CHECK (public.puede_documentos_soporte());

DROP POLICY IF EXISTS "ds_all_vendor_billing_rules" ON public.vendor_billing_rules;
CREATE POLICY "ds_all_vendor_billing_rules" ON public.vendor_billing_rules
  FOR ALL TO authenticated
  USING (public.puede_documentos_soporte()) WITH CHECK (public.puede_documentos_soporte());

DROP POLICY IF EXISTS "ds_all_payment_cards" ON public.payment_cards;
CREATE POLICY "ds_all_payment_cards" ON public.payment_cards
  FOR ALL TO authenticated
  USING (public.puede_documentos_soporte()) WITH CHECK (public.puede_documentos_soporte());

-- Documentos: lectura, inserción y actualización. SIN política de DELETE: nunca se borran
-- (se excluyen), para conservar la deduplicación, la auditoría y la trazabilidad con Alegra.
DROP POLICY IF EXISTS "ds_all_purchase_documents" ON public.purchase_documents;
DROP POLICY IF EXISTS "ds_select_purchase_documents" ON public.purchase_documents;
CREATE POLICY "ds_select_purchase_documents" ON public.purchase_documents
  FOR SELECT TO authenticated USING (public.puede_documentos_soporte());
DROP POLICY IF EXISTS "ds_insert_purchase_documents" ON public.purchase_documents;
CREATE POLICY "ds_insert_purchase_documents" ON public.purchase_documents
  FOR INSERT TO authenticated WITH CHECK (public.puede_documentos_soporte());
DROP POLICY IF EXISTS "ds_update_purchase_documents" ON public.purchase_documents;
CREATE POLICY "ds_update_purchase_documents" ON public.purchase_documents
  FOR UPDATE TO authenticated
  USING (public.puede_documentos_soporte()) WITH CHECK (public.puede_documentos_soporte());

-- Auditoría: se lee y se inserta; no se edita ni borra.
DROP POLICY IF EXISTS "ds_select_purchase_document_events" ON public.purchase_document_events;
CREATE POLICY "ds_select_purchase_document_events" ON public.purchase_document_events
  FOR SELECT TO authenticated USING (public.puede_documentos_soporte());
DROP POLICY IF EXISTS "ds_insert_purchase_document_events" ON public.purchase_document_events;
CREATE POLICY "ds_insert_purchase_document_events" ON public.purchase_document_events
  FOR INSERT TO authenticated WITH CHECK (public.puede_documentos_soporte());

-- TRM oficial: dato público, lectura para todos los autenticados; escritura solo con permiso.
DROP POLICY IF EXISTS "auth_select_official_trm_rates" ON public.official_trm_rates;
CREATE POLICY "auth_select_official_trm_rates" ON public.official_trm_rates
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "ds_insert_official_trm_rates" ON public.official_trm_rates;
CREATE POLICY "ds_insert_official_trm_rates" ON public.official_trm_rates
  FOR INSERT TO authenticated WITH CHECK (public.puede_documentos_soporte());

-- ---------------------------------------------------------------------------
-- 7. Storage: bucket privado para los recibos
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'purchase-documents',
  'purchase-documents',
  false,
  10485760, -- 10 MB
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "ds_select_purchase_documents_bucket" ON storage.objects;
CREATE POLICY "ds_select_purchase_documents_bucket" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'purchase-documents' AND public.puede_documentos_soporte());

DROP POLICY IF EXISTS "ds_insert_purchase_documents_bucket" ON storage.objects;
CREATE POLICY "ds_insert_purchase_documents_bucket" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'purchase-documents' AND public.puede_documentos_soporte());

-- ---------------------------------------------------------------------------
-- 8. Facturas Gasto: vínculo único con el documento de origen (idempotencia)
-- ---------------------------------------------------------------------------
-- Un documento soporte genera como máximo un gasto: el índice único impide duplicarlo
-- aunque dos procesos intenten crearlo a la vez o falle guardar el vínculo inverso.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'expense_invoices' AND column_name = 'documento_soporte_id'
  ) THEN
    ALTER TABLE public.expense_invoices
      ADD COLUMN documento_soporte_id uuid REFERENCES public.purchase_documents(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS expense_invoices_documento_soporte_unique
  ON public.expense_invoices (documento_soporte_id)
  WHERE documento_soporte_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 9. Seed: tarjetas del Worker (cfg:cards). ultimos4 → id de cuenta en Alegra.
-- ---------------------------------------------------------------------------
INSERT INTO public.payment_cards (ultimos4, alegra_cuenta_id, descripcion) VALUES
  ('2493', '4', 'Migrada del Worker de Cloudflare'),
  ('4613', '7', 'Migrada del Worker de Cloudflare'),
  ('4739', '7', 'Migrada del Worker de Cloudflare'),
  ('8959', '7', 'Migrada del Worker de Cloudflare'),
  ('9498', '8', 'Migrada del Worker de Cloudflare')
ON CONFLICT (ultimos4) DO NOTHING;
