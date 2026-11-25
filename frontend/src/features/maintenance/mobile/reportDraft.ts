/**
 * Bozza del rapportino firmato dal telefono (spec 2026-11-23): resta nel telefono
 * (`localStorage`, una per scadenza) finché non si invia. Le firme non si salvano:
 * vivono solo in memoria. `toPayload` produce il corpo di
 * `POST /maintenance-events/signed-report/`.
 */
import type { MtTarget, TodoRow } from '../../../pages/maintenanceTypes'
import { todayIso } from '../mtModel'

export type Company = 'biotron' | 'medical_imaging'
export type InterventionType = 'warranty' | 'out_of_warranty' | 'installation' | 'contract'
export type Place = 'in_house' | 'on_site' | 'pickup' | 'other'
export type ReportResult = 'ok' | 'partial' | 'ko'
export type InstrumentRow = { type: string; model: string; serial: string }

/** Etichette come in backend/maintenance/reports.py. */
export const COMPANY_LABEL: Record<Company, string> = { biotron: 'Biotron S.p.A.', medical_imaging: 'Medical Imaging srl' }
export const INTERVENTION_LABEL: Record<InterventionType, string> = {
  warranty: 'Riparazioni in garanzia',
  out_of_warranty: 'Riparazione fuori garanzia',
  installation: 'Installazione, collaudo e training',
  contract: 'Riparazione su contratto',
}
export const PLACE_LABEL: Record<Place, string> = { in_house: 'In sede', on_site: 'Presso il cliente', pickup: 'Ritiro apparecchio', other: 'Altro' }

export type ReportDraft = {
  client_uuid: string
  plan: number
  /** Scadenza della riga quando la bozza è nata: una bozza di un'altra scadenza si scarta. */
  due_date: string
  inventory: number | null
  device: number | null
  performed_at: string
  result: ReportResult
  tech: number | null
  company: Company | null
  intervention_type: InterventionType
  request_text: string
  /** '' = vuota */
  request_date: string
  work_done: string
  instruments: InstrumentRow[]
  spare_parts: string[]
  place: Place
  place_other: string
  /** 'HH:MM' o '' */
  start_time: string
  end_time: string
  hours_text: string
  km: number | null
  customer_signer_name: string
  /** Altri sistemi dello stesso rapportino (selezione in Scadenze). */
  targets?: { plan: number; inventory?: number; device?: number }[]
}

const PREFIX = 'archie.mreport.'
const COMPANY_KEY = 'archie.mreport.company'
const TECH_KEY = 'archie.mreport.tech'

export const draftKey = (planId: number | string, target: MtTarget, targetId: number | string) => `${PREFIX}${planId}.${target}.${targetId}`

export function loadDraft(key: string): ReportDraft | null {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const d = JSON.parse(raw) as ReportDraft
    return d && typeof d === 'object' && typeof d.client_uuid === 'string' ? d : null
  } catch {
    return null
  }
}

export function saveDraft(key: string, d: ReportDraft) {
  try { localStorage.setItem(key, JSON.stringify(d)) } catch { /* senza storage la bozza resta in memoria */ }
}

export function clearDraft(key: string) {
  try { localStorage.removeItem(key) } catch { /* niente */ }
}

/** Ultima azienda e ultimo tecnico usati su questo telefono. */
export function lastChoices(): { company: Company | null; tech: number | null } {
  try {
    const c = localStorage.getItem(COMPANY_KEY)
    const t = Number(localStorage.getItem(TECH_KEY))
    return { company: c === 'biotron' || c === 'medical_imaging' ? c : null, tech: Number.isInteger(t) && t > 0 ? t : null }
  } catch {
    return { company: null, tech: null }
  }
}

export function rememberChoices(company: Company | null, tech: number | null) {
  try {
    if (company) localStorage.setItem(COMPANY_KEY, company)
    if (tech) localStorage.setItem(TECH_KEY, String(tech))
  } catch { /* niente */ }
}

function uuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  // Contesti non sicuri (http in LAN): randomUUID non c'è, getRandomValues sì.
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

export function newDraft(row: TodoRow, lastCompany: Company | null, lastTechId: number | null, extra: TodoRow[] = []): ReportDraft {
  const dev = row.target === 'device'
  const plans = [...new Set([row, ...extra].map((r) => r.plan_title))]
  return {
    client_uuid: uuid(),
    plan: row.plan_id,
    due_date: row.next_due_date ?? '',
    inventory: dev ? null : (row.inventory_id ?? null),
    device: dev ? (row.device_id ?? null) : null,
    performed_at: todayIso(),
    result: 'ok',
    tech: lastTechId,
    company: lastCompany,
    intervention_type: 'contract',
    request_text: `Manutenzione programmata — ${plans.join(', ')}`,
    request_date: row.next_due_date ?? '',
    work_done: '',
    instruments: [],
    spare_parts: [],
    place: 'on_site',
    place_other: '',
    start_time: '',
    end_time: '',
    hours_text: '',
    km: null,
    customer_signer_name: '',
    ...(extra.length ? { targets: extra.map((r) => (r.target === 'device' ? { plan: r.plan_id, device: r.device_id as number } : { plan: r.plan_id, inventory: r.inventory_id as number })) } : {}),
  }
}

const minutesOf = (t: string) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(t)
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

/** «2 h 15» tra inizio e fine (fine prima dell'inizio = oltre mezzanotte); '' se manca un orario. */
export function computeHours(start: string, end: string): string {
  const a = minutesOf(start)
  const b = minutesOf(end)
  if (a == null || b == null) return ''
  const tot = (b - a + 24 * 60) % (24 * 60)
  const h = Math.floor(tot / 60)
  const m = tot % 60
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`
}

/** Corpo di `POST /maintenance-events/signed-report/`. Gli strumenti solo per Biotron. */
export function toPayload(d: ReportDraft, techSignature: string, customerSignature: string) {
  return {
    client_uuid: d.client_uuid,
    plan: d.plan,
    ...(d.device != null ? { device: d.device } : { inventory: d.inventory }),
    performed_at: d.performed_at,
    result: d.result,
    tech: d.tech,
    company: d.company,
    intervention_type: d.intervention_type,
    request_text: d.request_text.trim(),
    request_date: d.request_date || null,
    work_done: d.work_done.trim(),
    ...(d.company === 'biotron'
      ? { instruments: d.instruments.filter((r) => r.type.trim() || r.model.trim() || r.serial.trim()) }
      : {}),
    spare_parts: d.spare_parts.filter((s) => s.trim()),
    place: d.place,
    place_other: d.place === 'other' ? d.place_other.trim() : '',
    start_time: d.start_time || null,
    end_time: d.end_time || null,
    hours_text: d.hours_text.trim(),
    km: d.km,
    customer_signer_name: d.customer_signer_name.trim(),
    ...(d.targets?.length ? { targets: d.targets } : {}),
    tech_signature: techSignature,
    customer_signature: customerSignature,
  }
}

export type DraftErrors = Partial<Record<keyof ReportDraft, string>>

/** Campi mancanti o non validi della bozza, con il messaggio da mostrare. */
export function draftErrors(d: ReportDraft): DraftErrors {
  const e: DraftErrors = {}
  if (!d.company) e.company = "Scegli l'intestazione."
  if (!d.request_text.trim()) e.request_text = 'Scrivi la richiesta di intervento.'
  if (!d.tech) e.tech = 'Scegli il tecnico.'
  if (!d.performed_at) e.performed_at = "Indica la data dell'intervento."
  else if (d.performed_at > todayIso()) e.performed_at = 'La data non può essere nel futuro.'
  if (!d.work_done.trim()) {
    e.work_done = d.result === 'ok' ? 'Scrivi il lavoro eseguito.' : 'Per KO e parziale scrivi cosa è stato fatto e cosa resta da fare.'
  }
  if (d.place === 'other' && !d.place_other.trim()) e.place_other = "Indica il luogo dell'intervento."
  if (d.km != null && (!Number.isInteger(d.km) || d.km < 0 || d.km > 100_000)) e.km = 'Km non validi.'
  return e
}

// ---- Rapportino di un PO (spec 2026-11-24): stessa bozza, senza scadenza/esito/tecnico, con «Apparecchio» ----

/** La richiesta di rapporto come la dà `GET /po-report-requests/<id>/`. */
export type PoRequest = {
  id: number
  po_number: string
  customer_name: string
  customer_address?: string
  description: string
  requested_at: string
  requested_by_name: string
  kind: 'ordinario' | 'extra'
  assets: { label: string }[]
}

/** Bozza di un PO: i campi della scadenza (plan, esito, tecnico) restano ai predefiniti e non si inviano. */
export type PoReportDraft = ReportDraft & { device_text: string }

export const poDraftKey = (requestId: number | string) => `${PREFIX}po.${requestId}`

export function newPoDraft(req: PoRequest, lastCompany: Company | null): PoReportDraft {
  return {
    client_uuid: uuid(),
    plan: 0,
    due_date: '',
    inventory: null,
    device: null,
    performed_at: todayIso(),
    result: 'ok',
    tech: null,
    company: lastCompany,
    intervention_type: req.kind === 'extra' ? 'out_of_warranty' : 'contract',
    request_text: req.description,
    request_date: req.requested_at.slice(0, 10),
    work_done: '',
    instruments: [],
    spare_parts: [],
    place: 'on_site',
    place_other: '',
    start_time: '',
    end_time: '',
    hours_text: '',
    km: null,
    customer_signer_name: '',
    device_text: '',
  }
}

/** Corpo di `POST /po-report-requests/<id>/signed-report/`: niente piano, scadenza, esito né tecnico. */
export function toPoPayload(d: PoReportDraft, techSignature: string, customerSignature: string) {
  const base: Record<string, unknown> = toPayload(d, techSignature, customerSignature)
  for (const k of ['plan', 'inventory', 'device', 'result', 'tech']) delete base[k]
  return { ...base, device_text: d.device_text.trim() }
}

export type PoDraftErrors = Partial<Record<keyof PoReportDraft, string>>

/** Errori della bozza di un PO: come la manutenzione, ma «Apparecchio» al posto del tecnico. */
export function poDraftErrors(d: PoReportDraft): PoDraftErrors {
  const e: PoDraftErrors = { ...draftErrors({ ...d, tech: 1, result: 'ok' }) }
  if (!d.device_text.trim()) e.device_text = "Indica l'apparecchio."
  return e
}
