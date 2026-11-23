// Tipi condivisi tra Maintenance.tsx, MaintenancePlans.tsx e Rapportini.tsx

export type PlanRow = {
  id: number
  /** inventory: copre gli inventari per tipo · device: device scelti uno per uno */
  target?: 'inventory' | 'device'
  customer: number
  customer_code?: string | null
  customer_name?: string | null
  /** Area del piano (visibilità e modifica come le issue). */
  area?: number | null
  area_label?: string | null
  /** false: piano di un'altra area, in sola lettura. */
  can_edit?: boolean
  inventory_types: number[]
  inventory_type_labels?: string[]
  covered_count?: number | null
  completed_count?: number | null
  /** Manutenzioni ancora da fare / scadute nel ciclo corrente (solo in elenco). */
  todo_count?: number | null
  overdue_count?: number | null
  title: string
  schedule_type: string
  interval_value?: number | null
  interval_unit?: string | null
  fixed_month?: number | null
  fixed_day?: number | null
  next_due_date: string
  last_done_date?: string | null
  alert_days_before: number
  is_active: boolean
  notes?: string | null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  custom_fields?: Record<string, any> | null
  deleted_at?: string | null
}

export type EventRow = {
  id: number
  plan: number
  plan_title?: string | null
  inventory?: number | null
  inventory_name?: string | null
  device?: number | null
  device_label?: string | null
  device_serial?: string | null
  inventory_hostname?: string | null
  inventory_knumber?: string | null
  customer_code?: string | null
  customer_name?: string | null
  customer_id?: number | null
  site_id?: number | null
  site_name?: string | null
  performed_at: string
  result: string
  tech?: number | null
  tech_name?: string | null
  created_by?: number | null
  created_by_username?: string | null
  notes?: string | null
  pdf_url?: string | null
  /** Rapportino firmato dal telefono (bloccato); null per i rapportini normali. */
  report?: SignedReport | null
  deleted_at?: string | null
  created_at?: string | null
}

export type SignedReport = {
  company: string
  company_label: string
  number: number
  signed_at: string
  customer_signer_name: string
}

export type RapportinoContext = {
  /** Righe da compilare — sempre almeno una.
   *  In modalità singola c'è un solo elemento;
   *  in multi-selezione ce ne sono N. */
  rows: TodoRow[]
  /** Comodità: dati del primo (o unico) elemento */
  plan_id: number
  plan_title: string
  inventory_id: number
  inventory_name: string
  customer_id: number
  customer_name: string
  /** Legacy — mantenuto per compatibilità col bulk-toggle dentro sibling */
  siblingOverdue: TodoRow[]
}

/** Lato della manutenzione (spec 2026-11-22): inventari o device. */
export type MtTarget = 'inventory' | 'device'

export type TodoRow = {
  /** inventory: riga di un piano Inventari · device: riga di un piano Device */
  target: MtTarget
  plan_id: number
  plan_title: string
  plan_area_id?: number | null
  plan_area_label?: string | null
  plan_alert_days_before: number
  /** Solo righe inventario */
  inventory_id?: number
  inventory_name?: string
  /** Solo righe device */
  device_id?: number
  device_label?: string
  serial_number?: string | null
  reparto?: string | null
  room?: string | null
  plan_device_id?: number | null
  customer_id: number
  customer_code: string
  customer_name: string
  site_id?: number | null
  site_name?: string | null
  type_label?: string | null
  knumber?: string | null
  hostname?: string | null
  next_due_date: string
  /** Data sovrascritta manualmente per questo inventory (null = eredita dal piano) */
  due_date_override?: string | null
  /** Data originale del piano (sempre presente quando due_date_override è valorizzato) */
  plan_next_due_date?: string | null
  /** ID del record MaintenancePlanInventory (pivot), null se non ancora creato */
  plan_inventory_id?: number | null
  /** Ultima esecuzione registrata per questa coppia (piano, inventory), qualunque ciclo. */
  last_result?: 'ok' | 'ko' | 'partial' | 'not_planned' | null
  last_date?: string | null
  schedule_type: string
  interval_value?: number | null
  interval_unit?: string | null
  fixed_month?: number | null
  fixed_day?: number | null
}
