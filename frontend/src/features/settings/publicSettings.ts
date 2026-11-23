import * as React from 'react'
import { api } from '@shared/api/client'

/** Valori delle Impostazioni di Archie che servono a tutti (GET /api/app-settings/public/, spec 2026-11-23). */
export type PublicSettings = {
  waiting_reasons: { key: string; label: string }[]
  maintenance_default_alert_days: number
  upload_max_mb: Record<'issue' | 'contract' | 'po' | 'expense' | 'feedback', number>
  issues_autoclose_days: number
  area_tasks_hide_completed_days: number
  maintenance_notify_window_days: number
  notifications_digest_hour: number
}

/** I valori di prima: valgono finché la risposta non arriva o se la richiesta fallisce. */
export const PUBLIC_DEFAULTS: PublicSettings = {
  waiting_reasons: [
    { key: 'philips', label: 'Philips' }, { key: 'elco', label: 'Elco' }, { key: 'cliente', label: 'Cliente' },
    { key: 'exprivia', label: 'Exprivia' }, { key: 'altro', label: 'Altro' },
  ],
  maintenance_default_alert_days: 14,
  upload_max_mb: { issue: 25, contract: 15, po: 15, expense: 15, feedback: 10 },
  issues_autoclose_days: 2,
  area_tasks_hide_completed_days: 3,
  maintenance_notify_window_days: 30,
  notifications_digest_hour: 8,
}

const num = (v: unknown, fallback: number) => (typeof v === 'number' ? v : fallback)

let cache: PublicSettings | null = null
let pending: Promise<PublicSettings> | null = null
const listeners = new Set<(s: PublicSettings) => void>()

function normalize(d: Partial<PublicSettings> | undefined): PublicSettings {
  return {
    waiting_reasons: Array.isArray(d?.waiting_reasons) && d.waiting_reasons.length ? d.waiting_reasons : PUBLIC_DEFAULTS.waiting_reasons,
    maintenance_default_alert_days: typeof d?.maintenance_default_alert_days === 'number' ? d.maintenance_default_alert_days : PUBLIC_DEFAULTS.maintenance_default_alert_days,
    upload_max_mb: { ...PUBLIC_DEFAULTS.upload_max_mb, ...(d?.upload_max_mb ?? {}) },
    issues_autoclose_days: num(d?.issues_autoclose_days, PUBLIC_DEFAULTS.issues_autoclose_days),
    area_tasks_hide_completed_days: num(d?.area_tasks_hide_completed_days, PUBLIC_DEFAULTS.area_tasks_hide_completed_days),
    maintenance_notify_window_days: num(d?.maintenance_notify_window_days, PUBLIC_DEFAULTS.maintenance_notify_window_days),
    notifications_digest_hour: num(d?.notifications_digest_hour, PUBLIC_DEFAULTS.notifications_digest_hour),
  }
}

function load(): Promise<PublicSettings> {
  if (!pending) {
    pending = api.get<Partial<PublicSettings>>('/app-settings/public/')
      .then((r) => normalize(r.data))
      .catch(() => PUBLIC_DEFAULTS)
      .then((s) => { cache = s; listeners.forEach((l) => l(s)); return s })
  }
  return pending
}

/** Dopo il salvataggio delle Impostazioni (e nei test): la prossima lettura chiede di nuovo al server. */
export function resetPublicSettingsCache() { cache = null; pending = null }

/** Impostazioni pubbliche, una sola richiesta per sessione della pagina. */
export function usePublicSettings(): PublicSettings {
  const [s, setS] = React.useState<PublicSettings>(cache ?? PUBLIC_DEFAULTS)
  React.useEffect(() => {
    listeners.add(setS)
    void load().then(setS)
    return () => { listeners.delete(setS) }
  }, [])
  return s
}

/** Motivi dell'attesa come mappa chiave → etichetta (per le scelte di issue e task di area). */
export function useWaitingReasonMeta(): Record<string, { label: string }> {
  const { waiting_reasons } = usePublicSettings()
  return React.useMemo(() => Object.fromEntries(waiting_reasons.map((r) => [r.key, { label: r.label }])), [waiting_reasons])
}

/** Scelte del motivo dell'attesa: quelle dell'elenco più il motivo già salvato, se è stato tolto
 *  dall'elenco (resta valido su quella issue o quel task e si mostra col suo nome). */
export function reasonOptions(meta: Record<string, { label: string }>, current?: string | null, currentLabel?: string | null) {
  const opts = Object.entries(meta).map(([value, m]) => ({ value, label: m.label }))
  if (current && !meta[current]) opts.push({ value: current, label: currentLabel || current.charAt(0).toUpperCase() + current.slice(1) })
  return opts
}

/** «1 giorno» / «N giorni». */
export const giorni = (n: number) => `${n} ${n === 1 ? 'giorno' : 'giorni'}`

/** Etichetta di un motivo dall'elenco già caricato (per codice fuori dai componenti, come la
 *  cronologia della issue); un motivo tolto si mostra dalla chiave con l'iniziale maiuscola. */
export function waitingReasonLabel(key: string): string {
  if (!key) return ''
  const found = (cache ?? PUBLIC_DEFAULTS).waiting_reasons.find((r) => r.key === key)
  return found ? found.label : key.charAt(0).toUpperCase() + key.slice(1)
}
