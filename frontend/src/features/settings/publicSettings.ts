import * as React from 'react'
import { api } from '@shared/api/client'

/** Valori delle Impostazioni di Archie che servono a tutti (GET /api/app-settings/public/, spec 2026-11-23). */
export type PublicSettings = {
  waiting_reasons: { key: string; label: string }[]
  maintenance_default_alert_days: number
  upload_max_mb: Record<'issue' | 'contract' | 'po' | 'expense' | 'feedback', number>
}

/** I valori di prima: valgono finché la risposta non arriva o se la richiesta fallisce. */
export const PUBLIC_DEFAULTS: PublicSettings = {
  waiting_reasons: [
    { key: 'philips', label: 'Philips' }, { key: 'elco', label: 'Elco' }, { key: 'cliente', label: 'Cliente' },
    { key: 'exprivia', label: 'Exprivia' }, { key: 'altro', label: 'Altro' },
  ],
  maintenance_default_alert_days: 14,
  upload_max_mb: { issue: 25, contract: 15, po: 15, expense: 15, feedback: 10 },
}

let cache: PublicSettings | null = null
let pending: Promise<PublicSettings> | null = null
const listeners = new Set<(s: PublicSettings) => void>()

function normalize(d: Partial<PublicSettings> | undefined): PublicSettings {
  return {
    waiting_reasons: Array.isArray(d?.waiting_reasons) && d.waiting_reasons.length ? d.waiting_reasons : PUBLIC_DEFAULTS.waiting_reasons,
    maintenance_default_alert_days: typeof d?.maintenance_default_alert_days === 'number' ? d.maintenance_default_alert_days : PUBLIC_DEFAULTS.maintenance_default_alert_days,
    upload_max_mb: { ...PUBLIC_DEFAULTS.upload_max_mb, ...(d?.upload_max_mb ?? {}) },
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
