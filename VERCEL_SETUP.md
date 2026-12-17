# Vercel Deployment Setup

## Opción 1: Setup Manual (Recomendado - 2 minutos)

### 1. Conectar GitHub a Vercel
1. Ve a [vercel.com](https://vercel.com)
2. Haz login o crea una cuenta
3. Haz clic en "New Project"
4. Selecciona "Import Git Repository"
5. Busca y selecciona `johacku/finanzas-hacku`
6. Haz clic en "Import"

### 2. Configurar Variables de Entorno
Después de importar, verás una pantalla de configuración:

1. En "Environment Variables", agrega:
   - **Key**: `OPENAI_API_KEY`
   - **Value**: (tu API key)
   - **Environments**: Selecciona "Production" y "Preview"

2. También agrega (si no están):
   - `NEXT_PUBLIC_SUPABASE_URL`: `https://zipgcfmwvvjtmjwvrywz.supabase.co`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`: `sb_publishable_4SHDVysHMSJdVhrUuZvhMw_iKPSstMp`

3. Haz clic en "Deploy"

### 3. Verificar Deploy
- El proyecto comenzará a deployarse automáticamente
- Espera a que termine (toma ~2-3 minutos)
- Verás una URL como `https://finanzas-hacku.vercel.app`

---

## Opción 2: Configuración Automática (CLI)

Si tienes Vercel CLI instalado:

```bash
# 1. Instalar Vercel CLI (si no está instalado)
npm i -g vercel

# 2. Login a Vercel
vercel login

# 3. Link al proyecto
vercel link

# 4. Configurar variables de entorno
vercel env add OPENAI_API_KEY
# Pega tu API key cuando se pida

# 5. Deploy a producción
vercel --prod
```

---

## Variables de entorno: Documentos Soporte (DS) en Alegra

Requeridas por la sección **Documentos Soporte** (`/compras-alegra`).
Spec: `specs/004-automatizacion-facturas-compra`.

Crearlas en Vercel → *Settings → Environment Variables*, en **Production** y **Preview**.
Los valores son los mismos que usa hoy el Worker de Cloudflare: están en su `wrangler.toml`
o en el panel de Cloudflare (*Workers → el worker → Settings → Variables*).

### Variables nuevas que hay que crear

| Variable | Obligatoria | Qué es | De dónde sale el valor |
|---|---|---|---|
| `ALEGRA_DS_NUMBER_TEMPLATE_ID` | Sí* | ID de la numeración de Documento Soporte en Alegra | Variable del mismo nombre en el Worker |
| `DS_NUMBERING_NAME` | Sí* | Nombre de esa numeración (alternativa al ID; se busca por nombre en Alegra) | Variable del mismo nombre en el Worker |
| `DS_PAYMENT_METHOD` | Sí | Forma de pago del DS (valor por defecto del Worker) | Variable del mismo nombre en el Worker |
| `DS_PAYMENT_TYPE` | Sí | Medio de pago por defecto del DS (tarjeta de crédito) | Variable del mismo nombre en el Worker |
| `DS_TRANSFER_ACCOUNT_ID` | Sí | Cuenta de Alegra que se usa cuando la tarjeta del recibo no está registrada (el pago queda como transferencia) | Variable del mismo nombre en el Worker |

\* Basta con **una** de las dos: `ALEGRA_DS_NUMBER_TEMPLATE_ID` (recomendada) o `DS_NUMBERING_NAME`.

Sin estas variables los documentos quedan en estado **Error** con un mensaje que indica cuál falta.

### Variable de seguridad: `DS_ALEGRA_MODE` — NO crearla todavía

| Valor | Comportamiento |
|---|---|
| *(no existe)* o cualquier otro valor | **Simulación**: se lee el recibo, se resuelve todo y se arma el DS, pero **no se envía nada a Alegra** (no crea DS, no adjunta, no sella, no crea proveedores) ni se crea el gasto en Facturas Gasto. |
| `live` | **Real**: crea el DS y el Comprobante de Egreso en Alegra, adjunta el recibo, permite sellar ante la DIAN y registra el gasto. |

Mientras se prueba, **no crear esta variable**. Solo se agrega con el valor `live` cuando se decida
generar documentos reales. La pantalla muestra siempre el modo activo (azul "Simulación" / rojo "Alegra real").

### Opcional

| Variable | Qué es | Por defecto |
|---|---|---|
| `OPENAI_MODEL` | Modelo de OpenAI para leer los recibos | `gpt-4o` |

### Ya existentes (se reutilizan, no hay que crearlas si ya están)

`ALEGRA_API_EMAIL`, `ALEGRA_API_TOKEN`, `OPENAI_API_KEY`, `NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_ANON_KEY`.

---

## Variables de entorno: Sincronización con el modelo financiero («Customer List»)

Requeridas por **spec 005-contacto-cobranza-clientes** para que guardar un cliente
actualice la hoja «hackU Financial Model V2 Auto» (pestaña «Customer List»).

Crearlas en Vercel → *Settings → Environment Variables*, en **Production** y **Preview**.

| Variable | Obligatoria | Qué es |
|---|---|---|
| `GOOGLE_SA_CLIENT_EMAIL` | Sí | Email de la cuenta de servicio de Google (termina en `...iam.gserviceaccount.com`) |
| `GOOGLE_SA_PRIVATE_KEY` | Sí | Private key de esa cuenta de servicio (JSON de la cuenta de servicio), con los saltos de línea escapados como `\n` |
| `CUSTOMER_LIST_SPREADSHEET_ID` | Sí | `1jA_nNMOE41C34cOMgwP6bD-fta_beuVS5TRPbZhsGus` |

Sin estas 3 variables, el cliente se guarda igual en la app; solo se avisa que no se
pudo sincronizar con el modelo y queda el error en el cliente para reintentar (FR-012).

**Importante:** la cuenta de servicio debe estar compartida como **editor** de la
hoja (la hoja es de jeremy@hacku.co — alguien con permiso de edición debe
compartirla con el email de `GOOGLE_SA_CLIENT_EMAIL`). Nunca local/QA apuntan a la
hoja real salvo que se configure a propósito.

### Además de las variables

1. Ejecutar la migración `supabase/migrations/051_purchase_documents.sql` en el SQL Editor de Supabase.
2. Habilitar a cada usuario que usará la sección (después debe cerrar sesión y volver a entrar):
   ```sql
   UPDATE auth.users
      SET raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"puede_documentos_soporte": true}'
    WHERE email = '<correo>';
   ```

---

## Después del Deploy

✅ Vercel automáticamente:
- Deployará cada push a `main`
- Los PRs crearán "Preview Deployments"
- Las variables de entorno estarán disponibles en todas las funciones serverless

### Monitorear Deployments
- Ve a tu dashboard en [vercel.com/dashboard](https://vercel.com/dashboard)
- Verás todos los deployments
- Los logs estarán disponibles para cada deploy
