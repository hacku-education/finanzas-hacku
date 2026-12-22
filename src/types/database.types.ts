/* eslint-disable @typescript-eslint/no-empty-object-type */
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  public: {
    Tables: {
      alegra_invoice_requests: {
        Row: {
          id: string
          alegra_invoice_id: string | null
          alegra_client_id: string
          alegra_client_name: string
          sociedad: string
          moneda: string
          fecha_emision: string
          fecha_vencimiento: string
          observaciones: string | null
          anotaciones: string | null
          items: Json
          subtotal: number
          impuestos: number
          total: number
          total_usd: number | null
          currency_exchange_rate: number | null
          status: Database['public']['Enums']['alegra_invoice_status']
          solicitante_email: string
          solicitante_nombre: string
          aprobado_por: string | null
          fecha_aprobacion: string | null
          oc_numero: string | null
          oc_url: string | null
          alegra_pdf_url: string | null
          alegra_numero_factura: string | null
          vendedor_nombre: string | null
          fecha_facturacion: string | null
          created_at: string
          updated_at: string
          correo_factura: string | null
        }
        Insert: {
          id?: string
          alegra_invoice_id?: string | null
          alegra_client_id: string
          alegra_client_name: string
          sociedad: string
          moneda?: string
          fecha_emision: string
          fecha_vencimiento: string
          observaciones?: string | null
          anotaciones?: string | null
          items?: Json
          subtotal?: number
          impuestos?: number
          total?: number
          total_usd?: number | null
          currency_exchange_rate?: number | null
          status?: Database['public']['Enums']['alegra_invoice_status']
          solicitante_email: string
          solicitante_nombre: string
          aprobado_por?: string | null
          fecha_aprobacion?: string | null
          oc_numero?: string | null
          oc_url?: string | null
          alegra_pdf_url?: string | null
          alegra_numero_factura?: string | null
          vendedor_nombre?: string | null
          fecha_facturacion?: string | null
          created_at?: string
          updated_at?: string
          correo_factura?: string | null
        }
        Update: {
          id?: string
          alegra_invoice_id?: string | null
          alegra_client_id?: string
          alegra_client_name?: string
          sociedad?: string
          moneda?: string
          fecha_emision?: string
          fecha_vencimiento?: string
          observaciones?: string | null
          anotaciones?: string | null
          items?: Json
          subtotal?: number
          impuestos?: number
          total?: number
          total_usd?: number | null
          currency_exchange_rate?: number | null
          status?: Database['public']['Enums']['alegra_invoice_status']
          solicitante_email?: string
          solicitante_nombre?: string
          aprobado_por?: string | null
          fecha_aprobacion?: string | null
          oc_numero?: string | null
          oc_url?: string | null
          alegra_pdf_url?: string | null
          alegra_numero_factura?: string | null
          vendedor_nombre?: string | null
          fecha_facturacion?: string | null
          created_at?: string
          updated_at?: string
          correo_factura?: string | null
        }
        Relationships: []
      }
      bank_accounts: {
        Row: {
          id: string
          nombre: string
          banco: string
          tipo: Database['public']['Enums']['bank_account_type']
          numero: string
          sociedad: string
          moneda: string
          titular: string | null
          activo: boolean
          notas: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          nombre: string
          banco: string
          tipo: Database['public']['Enums']['bank_account_type']
          numero: string
          sociedad: string
          moneda?: string
          titular?: string | null
          activo?: boolean
          notas?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          nombre?: string
          banco?: string
          tipo?: Database['public']['Enums']['bank_account_type']
          numero?: string
          sociedad?: string
          moneda?: string
          titular?: string | null
          activo?: boolean
          notas?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      customers: {
        Row: {
          id: string
          nombre_cliente: string
          sociedad_cliente: string | null
          pais: string | null
          ciudad: string | null
          industria: string | null
          kam_responsable: string | null
          plan_actual: string | null
          tiene_factoraje: boolean
          comentarios_factoraje: string | null
          created_at: string
          email: string | null
          tipo_identificacion: string | null
          numero_identificacion: string | null
          dv: string | null
          tipo_persona: string | null
          regimen: string | null
          direccion: string | null
          departamento: string | null
          alegra_contact_id: string | null
          alegra_sync_error: string | null
          contacto_cobranza_nombre: string | null
          contacto_cobranza_email: string | null
          contacto_cobranza_celular: string | null
          modelo_sync_error: string | null
          hunter_responsable: string | null
          dias_pago: number | null
          moneda_default: string | null
        }
        Insert: {
          id?: string
          nombre_cliente: string
          sociedad_cliente?: string | null
          pais?: string | null
          ciudad?: string | null
          industria?: string | null
          kam_responsable?: string | null
          plan_actual?: string | null
          tiene_factoraje?: boolean
          comentarios_factoraje?: string | null
          created_at?: string
          email?: string | null
          tipo_identificacion?: string | null
          numero_identificacion?: string | null
          dv?: string | null
          tipo_persona?: string | null
          regimen?: string | null
          direccion?: string | null
          departamento?: string | null
          alegra_contact_id?: string | null
          alegra_sync_error?: string | null
          contacto_cobranza_nombre?: string | null
          contacto_cobranza_email?: string | null
          contacto_cobranza_celular?: string | null
          modelo_sync_error?: string | null
          hunter_responsable?: string | null
          dias_pago?: number | null
          moneda_default?: string | null
        }
        Update: {
          id?: string
          nombre_cliente?: string
          sociedad_cliente?: string | null
          pais?: string | null
          ciudad?: string | null
          industria?: string | null
          kam_responsable?: string | null
          plan_actual?: string | null
          tiene_factoraje?: boolean
          comentarios_factoraje?: string | null
          created_at?: string
          email?: string | null
          tipo_identificacion?: string | null
          numero_identificacion?: string | null
          dv?: string | null
          tipo_persona?: string | null
          regimen?: string | null
          direccion?: string | null
          departamento?: string | null
          alegra_contact_id?: string | null
          alegra_sync_error?: string | null
          contacto_cobranza_nombre?: string | null
          contacto_cobranza_email?: string | null
          contacto_cobranza_celular?: string | null
          modelo_sync_error?: string | null
          hunter_responsable?: string | null
          dias_pago?: number | null
          moneda_default?: string | null
        }
        Relationships: []
      }
      daily_bank_balances: {
        Row: {
          id: string
          fecha: string
          bank_account_id: string
          saldo_inicial: number
          saldo_inicial_usd: number | null
          saldo_cierre: number | null
          saldo_cierre_usd: number | null
          registrado_por: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          fecha: string
          bank_account_id: string
          saldo_inicial?: number
          saldo_inicial_usd?: number | null
          saldo_cierre?: number | null
          saldo_cierre_usd?: number | null
          registrado_por?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          fecha?: string
          bank_account_id?: string
          saldo_inicial?: number
          saldo_inicial_usd?: number | null
          saldo_cierre?: number | null
          saldo_cierre_usd?: number | null
          registrado_por?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "daily_bank_balances_bank_account_id_fkey"
            columns: ["bank_account_id"]
            isOneToOne: false
            referencedRelation: "bank_accounts"
            referencedColumns: ["id"]
          }
        ]
      }
      expense_invoices: {
        Row: {
          id: string
          sociedad: string
          nombre_proveedor_concepto: string
          estado: string
          monto_presupuestado: number
          monto_real: number | null
          mes: string
          semana: number
          proveedor_id: string | null
          documento_url: string | null
          currency_exchange_rate: number | null
          local_currency_amount: number | null
          monto_usd: number | null
          categoria_nivel_2: string | null
          centro_costo: string | null
          proyecto: string | null
          tags: Json | null
          fecha_pago_o_cobro: string | null
          created_at: string
        }
        Insert: {
          id?: string
          sociedad: string
          nombre_proveedor_concepto: string
          estado?: string
          monto_presupuestado: number
          monto_real?: number | null
          mes: string
          semana: number
          proveedor_id?: string | null
          documento_url?: string | null
          currency_exchange_rate?: number | null
          local_currency_amount?: number | null
          monto_usd?: number | null
          categoria_nivel_2?: string | null
          centro_costo?: string | null
          proyecto?: string | null
          tags?: Json | null
          fecha_pago_o_cobro?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          sociedad?: string
          nombre_proveedor_concepto?: string
          estado?: string
          monto_presupuestado?: number
          monto_real?: number | null
          mes?: string
          semana?: number
          proveedor_id?: string | null
          documento_url?: string | null
          currency_exchange_rate?: number | null
          local_currency_amount?: number | null
          monto_usd?: number | null
          categoria_nivel_2?: string | null
          centro_costo?: string | null
          proyecto?: string | null
          tags?: Json | null
          fecha_pago_o_cobro?: string | null
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_expense_invoices_proveedor"
            columns: ["proveedor_id"]
            isOneToOne: false
            referencedRelation: "proveedores"
            referencedColumns: ["id"]
          }
        ]
      }
      financial_liabilities: {
        Row: {
          id: string
          sociedad: string
          nombre: string
          tipo: "line_of_credit" | "rotating_card" | "loan" | "other"
          banco: string | null
          moneda: string
          monto_total: number | null
          monto_disponible: number | null
          tasa_interes: number | null
          fecha_inicio: string | null
          fecha_vencimiento: string | null
          status: "active" | "paid_off" | "suspended" | "defaulted"
          notas: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          sociedad: string
          nombre: string
          tipo: "line_of_credit" | "rotating_card" | "loan" | "other"
          banco?: string | null
          moneda: string
          monto_total?: number | null
          monto_disponible?: number | null
          tasa_interes?: number | null
          fecha_inicio?: string | null
          fecha_vencimiento?: string | null
          status?: "active" | "paid_off" | "suspended" | "defaulted"
          notas?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          sociedad?: string
          nombre?: string
          tipo?: "line_of_credit" | "rotating_card" | "loan" | "other"
          banco?: string | null
          moneda?: string
          monto_total?: number | null
          monto_disponible?: number | null
          tasa_interes?: number | null
          fecha_inicio?: string | null
          fecha_vencimiento?: string | null
          status?: "active" | "paid_off" | "suspended" | "defaulted"
          notas?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      liability_movements: {
        Row: {
          id: string
          liability_id: string
          fecha_movimiento: string
          tipo_movimiento: string
          monto: number
          descripcion: string | null
          balance_despues: number | null
          created_at: string
        }
        Insert: {
          id?: string
          liability_id: string
          fecha_movimiento: string
          tipo_movimiento: string
          monto: number
          descripcion?: string | null
          balance_despues?: number | null
          created_at?: string
        }
        Update: {
          id?: string
          liability_id?: string
          fecha_movimiento?: string
          tipo_movimiento?: string
          monto?: number
          descripcion?: string | null
          balance_despues?: number | null
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "liability_movements_liability_id_fkey"
            columns: ["liability_id"]
            isOneToOne: false
            referencedRelation: "financial_liabilities"
            referencedColumns: ["id"]
          }
        ]
      }
      liability_payments: {
        Row: {
          id: string
          liability_id: string
          fecha_pago: string
          monto_pago: number
          monto_capital: number | null
          monto_interes: number | null
          estado: string
          notas: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          liability_id: string
          fecha_pago: string
          monto_pago: number
          monto_capital?: number | null
          monto_interes?: number | null
          estado?: string
          notas?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          liability_id?: string
          fecha_pago?: string
          monto_pago?: number
          monto_capital?: number | null
          monto_interes?: number | null
          estado?: string
          notas?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "liability_payments_liability_id_fkey"
            columns: ["liability_id"]
            isOneToOne: false
            referencedRelation: "financial_liabilities"
            referencedColumns: ["id"]
          }
        ]
      }
      income_invoices: {
        Row: {
          id: string
          sociedad: string
          razon_social_cliente: string
          estado: string
          moneda: string
          hacku_cliente: string | null
          tipo_documento: string | null
          numero_documento: string | null
          fecha_creacion: string
          fecha_vencimiento: string
          dia_pago_cliente: number
          dia_adelanto_factoraje: number | null
          tiene_factoraje: boolean
          fecha_factoraje: string | null
          fecha_cobro_factoring: string | null
          monto_no_recurrente: number
          monto_creacion_contenido: number
          monto_recurrente: number
          total_moneda_local: number | null
          fecha_pago_o_cobro: string | null
          total_usd: number | null
          meses_causados: number | null
          fecha_inicio_causacion: string | null
          fecha_fin_causacion: string | null
          vendedor: string | null
          vendedor_id: string | null
          porcentaje_comision: number | null
          comision_aliado: boolean
          porcentaje_comision_aliado: number | null
          semana_pago_factoraje: number | null
          cliente_id: string | null
          documento_url: string | null
          factoring_week_start: string | null
          currency_exchange_rate: number | null
          local_currency_amount: number | null
          es_cliente_nuevo: boolean
          canal_origen: string | null
          meses_facturados: number | null
          hacku_cliente_id: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          sociedad: string
          razon_social_cliente: string
          estado?: string
          moneda: string
          hacku_cliente?: string | null
          tipo_documento?: string | null
          numero_documento?: string | null
          fecha_creacion: string
          fecha_vencimiento: string
          dia_pago_cliente?: number
          dia_adelanto_factoraje?: number | null
          tiene_factoraje?: boolean
          fecha_factoraje?: string | null
          fecha_cobro_factoring?: string | null
          monto_no_recurrente?: number
          monto_creacion_contenido?: number
          monto_recurrente?: number
          fecha_pago_o_cobro?: string | null
          total_usd?: number | null
          meses_causados?: number | null
          fecha_inicio_causacion?: string | null
          fecha_fin_causacion?: string | null
          vendedor?: string | null
          vendedor_id?: string | null
          porcentaje_comision?: number | null
          comision_aliado?: boolean
          porcentaje_comision_aliado?: number | null
          semana_pago_factoraje?: number | null
          cliente_id?: string | null
          documento_url?: string | null
          factoring_week_start?: string | null
          currency_exchange_rate?: number | null
          local_currency_amount?: number | null
          es_cliente_nuevo?: boolean
          canal_origen?: string | null
          meses_facturados?: number | null
          hacku_cliente_id?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          sociedad?: string
          razon_social_cliente?: string
          estado?: string
          moneda?: string
          hacku_cliente?: string | null
          tipo_documento?: string | null
          numero_documento?: string | null
          fecha_creacion?: string
          fecha_vencimiento?: string
          dia_pago_cliente?: number
          dia_adelanto_factoraje?: number | null
          tiene_factoraje?: boolean
          fecha_factoraje?: string | null
          fecha_cobro_factoring?: string | null
          monto_no_recurrente?: number
          monto_creacion_contenido?: number
          monto_recurrente?: number
          fecha_pago_o_cobro?: string | null
          total_usd?: number | null
          meses_causados?: number | null
          fecha_inicio_causacion?: string | null
          fecha_fin_causacion?: string | null
          vendedor?: string | null
          vendedor_id?: string | null
          porcentaje_comision?: number | null
          comision_aliado?: boolean
          porcentaje_comision_aliado?: number | null
          semana_pago_factoraje?: number | null
          cliente_id?: string | null
          documento_url?: string | null
          factoring_week_start?: string | null
          currency_exchange_rate?: number | null
          local_currency_amount?: number | null
          es_cliente_nuevo?: boolean
          canal_origen?: string | null
          meses_facturados?: number | null
          hacku_cliente_id?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "income_invoices_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "income_invoices_hacku_cliente_id_fkey"
            columns: ["hacku_cliente_id"]
            isOneToOne: false
            referencedRelation: "hacku_clientes"
            referencedColumns: ["id"]
          }
        ]
      }
      payroll: {
        Row: {
          id: string
          nombre: string
          rol: string
          pais: string
          area: Database['public']['Enums']['expense_area']
          moneda_pago: Database['public']['Enums']['moneda_enum']
          sociedad: Database['public']['Enums']['sociedad_enum']
          cost_sga: Database['public']['Enums']['cost_sga']
          active: boolean
          monthly_amounts: Json
          ultimo_pago: number
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          nombre: string
          rol: string
          pais: string
          area: Database['public']['Enums']['expense_area']
          moneda_pago: Database['public']['Enums']['moneda_enum']
          sociedad: Database['public']['Enums']['sociedad_enum']
          cost_sga: Database['public']['Enums']['cost_sga']
          active?: boolean
          monthly_amounts?: Json
          ultimo_pago?: number
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          nombre?: string
          rol?: string
          pais?: string
          area?: Database['public']['Enums']['expense_area']
          moneda_pago?: Database['public']['Enums']['moneda_enum']
          sociedad?: Database['public']['Enums']['sociedad_enum']
          cost_sga?: Database['public']['Enums']['cost_sga']
          active?: boolean
          monthly_amounts?: Json
          ultimo_pago?: number
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      proveedores: {
        Row: {
          id: string
          nombre_proveedor: string
          sociedad_proveedor: string | null
          pais: string | null
          ciudad: string | null
          tipo_proveedor: string | null
          contacto_principal: string | null
          email: string | null
          telefono: string | null
          banco_pago: string | null
          cuenta_pago: string | null
          created_at: string
        }
        Insert: {
          id?: string
          nombre_proveedor: string
          sociedad_proveedor?: string | null
          pais?: string | null
          ciudad?: string | null
          tipo_proveedor?: string | null
          contacto_principal?: string | null
          email?: string | null
          telefono?: string | null
          banco_pago?: string | null
          cuenta_pago?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          nombre_proveedor?: string
          sociedad_proveedor?: string | null
          pais?: string | null
          ciudad?: string | null
          tipo_proveedor?: string | null
          contacto_principal?: string | null
          email?: string | null
          telefono?: string | null
          banco_pago?: string | null
          cuenta_pago?: string | null
          created_at?: string
        }
        Relationships: []
      }
      trm_rates: {
        Row: {
          id: string
          par: Database['public']['Enums']['currency_pair']
          fecha: string
          tasa_cierre: number
          created_at: string
        }
        Insert: {
          id?: string
          par: Database['public']['Enums']['currency_pair']
          fecha: string
          tasa_cierre: number
          created_at?: string
        }
        Update: {
          id?: string
          par?: Database['public']['Enums']['currency_pair']
          fecha?: string
          tasa_cierre?: number
          created_at?: string
        }
        Relationships: []
      }
      weekly_cashflow_entries: {
        Row: {
          id: string
          sociedad: string
          week_start_date: string
          estimated_cash_in: number
          realtime_cash_in: number | null
          estimated_cash_out: number
          realtime_cash_out: number | null
          net_cash_flow: number | null
          opening_balance: number | null
          closing_balance: number | null
          requires_additional_cash: boolean
          cash_gap_usd: number | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          sociedad: string
          week_start_date: string
          estimated_cash_in?: number
          realtime_cash_in?: number | null
          estimated_cash_out?: number
          realtime_cash_out?: number | null
          opening_balance?: number | null
          closing_balance?: number | null
          requires_additional_cash?: boolean
          cash_gap_usd?: number | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          sociedad?: string
          week_start_date?: string
          estimated_cash_in?: number
          realtime_cash_in?: number | null
          estimated_cash_out?: number
          realtime_cash_out?: number | null
          opening_balance?: number | null
          closing_balance?: number | null
          requires_additional_cash?: boolean
          cash_gap_usd?: number | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      payment_cards: {
        Row: {
          id: string
          ultimos4: string
          alegra_cuenta_id: string
          tipo: 'credit' | 'debit' | null
          descripcion: string | null
          activo: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          ultimos4: string
          alegra_cuenta_id: string
          tipo?: 'credit' | 'debit' | null
          descripcion?: string | null
          activo?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          ultimos4?: string
          alegra_cuenta_id?: string
          tipo?: 'credit' | 'debit' | null
          descripcion?: string | null
          activo?: boolean
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      purchase_batches: {
        Row: {
          id: string
          sociedad: Database['public']['Enums']['sociedad_enum']
          periodo: string
          nombre: string | null
          notas: string | null
          creado_por: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          sociedad?: Database['public']['Enums']['sociedad_enum']
          periodo: string
          nombre?: string | null
          notas?: string | null
          creado_por?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          sociedad?: Database['public']['Enums']['sociedad_enum']
          periodo?: string
          nombre?: string | null
          notas?: string | null
          creado_por?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      purchase_document_events: {
        Row: {
          id: number
          documento_id: string
          de: Database['public']['Enums']['purchase_doc_estado'] | null
          a: Database['public']['Enums']['purchase_doc_estado'] | null
          mensaje: string | null
          actor: string | null
          created_at: string
        }
        Insert: {
          id?: number
          documento_id: string
          de?: Database['public']['Enums']['purchase_doc_estado'] | null
          a?: Database['public']['Enums']['purchase_doc_estado'] | null
          mensaje?: string | null
          actor?: string | null
          created_at?: string
        }
        Update: {
          id?: number
          documento_id?: string
          de?: Database['public']['Enums']['purchase_doc_estado'] | null
          a?: Database['public']['Enums']['purchase_doc_estado'] | null
          mensaje?: string | null
          actor?: string | null
          created_at?: string
        }
        Relationships: []
      }
      purchase_documents: {
        Row: {
          id: string
          lote_id: string
          archivo_ruta: string
          archivo_nombre: string
          archivo_tipo: string | null
          archivo_tamano_bytes: number | null
          sha256: string
          estado: Database['public']['Enums']['purchase_doc_estado']
          mensaje: string | null
          datos_extraidos: Json | null
          datos_corregidos: Json | null
          regla_proveedor_id: string | null
          alegra_proveedor_id: string | null
          alegra_proveedor_nombre: string | null
          alegra_cuenta_pago_id: string | null
          metodo_pago: 'credit-card' | 'debit-card' | 'transfer' | null
          tarjeta_ultimos4: string | null
          fecha: string | null
          moneda: string | null
          subtotal: number | null
          impuestos: number | null
          total: number | null
          trm: number | null
          trm_fuente: 'superfinanciera' | 'manual' | null
          trm_vigencia_desde: string | null
          trm_vigencia_hasta: string | null
          total_cop: number | null
          referencia: string | null
          alegra_payload: Json | null
          alegra_ds_id: string | null
          alegra_ds_numero: string | null
          alegra_ce_id: string | null
          alegra_ce_numero: string | null
          adjunto_ok: boolean | null
          estado_dian: string | null
          factura_gasto_id: string | null
          duplicado_de: string | null
          motivo_exclusion: string | null
          intentos: number
          procesando_desde: string | null
          reclamo_id: string | null
          alegra_creacion_intentada_en: string | null
          creado_por: string | null
          generado_por: string | null
          generado_en: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          lote_id: string
          archivo_ruta: string
          archivo_nombre: string
          archivo_tipo?: string | null
          archivo_tamano_bytes?: number | null
          sha256: string
          estado?: Database['public']['Enums']['purchase_doc_estado']
          mensaje?: string | null
          datos_extraidos?: Json | null
          datos_corregidos?: Json | null
          regla_proveedor_id?: string | null
          alegra_proveedor_id?: string | null
          alegra_proveedor_nombre?: string | null
          alegra_cuenta_pago_id?: string | null
          metodo_pago?: 'credit-card' | 'debit-card' | 'transfer' | null
          tarjeta_ultimos4?: string | null
          fecha?: string | null
          moneda?: string | null
          subtotal?: number | null
          impuestos?: number | null
          total?: number | null
          trm?: number | null
          trm_fuente?: 'superfinanciera' | 'manual' | null
          trm_vigencia_desde?: string | null
          trm_vigencia_hasta?: string | null
          total_cop?: number | null
          referencia?: string | null
          alegra_payload?: Json | null
          alegra_ds_id?: string | null
          alegra_ds_numero?: string | null
          alegra_ce_id?: string | null
          alegra_ce_numero?: string | null
          adjunto_ok?: boolean | null
          estado_dian?: string | null
          factura_gasto_id?: string | null
          duplicado_de?: string | null
          motivo_exclusion?: string | null
          intentos?: number
          procesando_desde?: string | null
          reclamo_id?: string | null
          alegra_creacion_intentada_en?: string | null
          creado_por?: string | null
          generado_por?: string | null
          generado_en?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          lote_id?: string
          archivo_ruta?: string
          archivo_nombre?: string
          archivo_tipo?: string | null
          archivo_tamano_bytes?: number | null
          sha256?: string
          estado?: Database['public']['Enums']['purchase_doc_estado']
          mensaje?: string | null
          datos_extraidos?: Json | null
          datos_corregidos?: Json | null
          regla_proveedor_id?: string | null
          alegra_proveedor_id?: string | null
          alegra_proveedor_nombre?: string | null
          alegra_cuenta_pago_id?: string | null
          metodo_pago?: 'credit-card' | 'debit-card' | 'transfer' | null
          tarjeta_ultimos4?: string | null
          fecha?: string | null
          moneda?: string | null
          subtotal?: number | null
          impuestos?: number | null
          total?: number | null
          trm?: number | null
          trm_fuente?: 'superfinanciera' | 'manual' | null
          trm_vigencia_desde?: string | null
          trm_vigencia_hasta?: string | null
          total_cop?: number | null
          referencia?: string | null
          alegra_payload?: Json | null
          alegra_ds_id?: string | null
          alegra_ds_numero?: string | null
          alegra_ce_id?: string | null
          alegra_ce_numero?: string | null
          adjunto_ok?: boolean | null
          estado_dian?: string | null
          factura_gasto_id?: string | null
          duplicado_de?: string | null
          motivo_exclusion?: string | null
          intentos?: number
          procesando_desde?: string | null
          reclamo_id?: string | null
          alegra_creacion_intentada_en?: string | null
          creado_por?: string | null
          generado_por?: string | null
          generado_en?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      official_trm_rates: {
        Row: {
          vigencia_desde: string
          vigencia_hasta: string
          valor: number
          consultado_en: string
        }
        Insert: {
          vigencia_desde: string
          vigencia_hasta: string
          valor: number
          consultado_en?: string
        }
        Update: {
          vigencia_desde?: string
          vigencia_hasta?: string
          valor?: number
          consultado_en?: string
        }
        Relationships: []
      }
      vendor_billing_rules: {
        Row: {
          id: string
          nombre: string
          aliases: string[]
          alegra_proveedor_id: string
          identificacion_fiscal: string | null
          pais: string | null
          concepto: Json | null
          tipo_gasto: Database['public']['Enums']['expense_tipo'] | null
          area_gasto: Database['public']['Enums']['expense_area'] | null
          categoria_gasto: Database['public']['Enums']['expense_categoria'] | null
          activo: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          nombre: string
          aliases?: string[]
          alegra_proveedor_id: string
          identificacion_fiscal?: string | null
          pais?: string | null
          concepto?: Json | null
          tipo_gasto?: Database['public']['Enums']['expense_tipo'] | null
          area_gasto?: Database['public']['Enums']['expense_area'] | null
          categoria_gasto?: Database['public']['Enums']['expense_categoria'] | null
          activo?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          nombre?: string
          aliases?: string[]
          alegra_proveedor_id?: string
          identificacion_fiscal?: string | null
          pais?: string | null
          concepto?: Json | null
          tipo_gasto?: Database['public']['Enums']['expense_tipo'] | null
          area_gasto?: Database['public']['Enums']['expense_area'] | null
          categoria_gasto?: Database['public']['Enums']['expense_categoria'] | null
          activo?: boolean
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {}
    Functions: {
      puede_documentos_soporte: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
    }
    Enums: {
      alegra_invoice_status: "borrador" | "pendiente_aprobacion" | "aprobada" | "facturada" | "rechazada" | "anulada"
      bank_account_type: "ahorros" | "corriente" | "tdc"
      cost_sga: "Cost" | "SGA"
      currency_pair: "USDCOP" | "USDMXN" | "USDBRL" | "USDPEN" | "USDEUR"
      expense_area: "Global" | "Growth" | "Tech & Product" | "Operation & Finance" | "Student Success" | "Learning"
      expense_categoria: "Software" | "Payroll" | "Office" | "Marketing" | "Legal" | "Accounting" | "Travel" | "Other"
      expense_tipo: "Cost" | "SGA"
      frecuencia_recurrencia: "monthly" | "quarterly" | "annual" | "one-time"
      invoice_estado: "Pagada" | "Pendiente" | "Anulada" | "Vencida" | "Factoring"
      liability_status: "active" | "paid_off" | "suspended" | "defaulted"
      liability_type: "line_of_credit" | "rotating_card" | "loan" | "other"
      logica_prioridad: "Urgente" | "Media" | "Baja"
      moneda_enum: "COP" | "USD" | "MXN" | "BRL" | "EUR" | "PEN"
      purchase_doc_estado: "uploaded" | "extracting" | "needs_review" | "needs_provider" | "ready" | "processing" | "error" | "created" | "stamped" | "duplicate" | "not_receipt" | "manual" | "excluded"
      sociedad_enum: "hackÜ SAS" | "hackÜ LLC" | "hackÜ MEX" | "hackÜ PER" | "hackÜ BRA"
    }
    CompositeTypes: {}
  }
}
