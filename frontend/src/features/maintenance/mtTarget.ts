import * as React from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '@shared/api/client'

import { useAuth } from '../../auth/AuthProvider'
import { PERMS } from '../../auth/perms'
import type { MtTarget } from '../../pages/maintenanceTypes'

/** Parametro dell'indirizzo che sceglie il lato (link da notifiche, piani, scheda del device). */
export const MT_TARGET_PARAM = 'lato'

const fromParam = (v: string | null): MtTarget | null => (v === 'device' || v === 'inventory' ? v : null)

/** Suffisso per i link verso le pagine Manutenzione su un lato preciso: «lato=device». */
export const mtTargetQuery = (t: MtTarget | undefined | null) => `${MT_TARGET_PARAM}=${t === 'device' ? 'device' : 'inventory'}`

/** Lato di partenza (spec 2026-11-23): `?lato=` se c'è, altrimenti il predefinito dell'utente
 *  (impostato per utente o gruppo, calcolato dal server), altrimenti IT Asset. */
export function useStartSide(): MtTarget {
  const { me } = useAuth()
  const [params] = useSearchParams()
  return fromParam(params.get(MT_TARGET_PARAM)) ?? (me?.default_asset_side === 'device' ? 'device' : 'inventory')
}

/** Lato mostrato nelle pagine Manutenzione: parte sempre da `useStartSide()`; l'interruttore lo
 *  cambia solo per la visita (nessuna memoria nel browser). Senza `device.view_device` si resta
 *  sugli inventari. */
export function useMtTarget(): [MtTarget, (t: MtTarget) => void, boolean] {
  const { hasPerm } = useAuth()
  const canDevices = hasPerm(PERMS.device.device.view)
  const start = useStartSide()
  const [params, setParams] = useSearchParams()
  const urlSide = fromParam(params.get(MT_TARGET_PARAM))
  const [pref, setPref] = React.useState<MtTarget>(start)
  // Un link con un lato mentre si è già nella pagina (es. notifica): si segue il link. Solo il
  // parametro, non il predefinito: togliendo il parametro dopo un cambio a mano non si torna indietro.
  React.useEffect(() => { if (urlSide) setPref(urlSide) }, [urlSide])
  const set = React.useCallback((t: MtTarget) => {
    setPref(t)
    // Scelta a mano: il parametro dell'indirizzo non serve più.
    setParams((p) => { if (!p.has(MT_TARGET_PARAM)) return p; const n = new URLSearchParams(p); n.delete(MT_TARGET_PARAM); return n }, { replace: true })
  }, [setParams])
  return [canDevices ? pref : 'inventory', set, canDevices]
}

/** Scadute dell'altro lato, per il numero rosso dell'interruttore nelle pagine Piani e Rapportini:
 *  solo quel numero (`todo-stats?only=other_overdue`), senza tutti gli indicatori. */
export function useOtherOverdue(target: MtTarget, filters: Record<string, unknown>, reloadKey: unknown): number {
  const [n, setN] = React.useState(0)
  const key = JSON.stringify(filters)
  React.useEffect(() => {
    let alive = true
    api.get<{ other_overdue: number }>('/maintenance-plans/todo-stats/', { params: { target, ...JSON.parse(key), only: 'other_overdue' } })
      .then((r) => { if (alive) setN(r.data.other_overdue ?? 0) }).catch(() => { if (alive) setN(0) })
    return () => { alive = false }
  }, [target, key, reloadKey])
  return n
}
