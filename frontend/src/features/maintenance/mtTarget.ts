import * as React from 'react'
import { useSearchParams } from 'react-router-dom'

import { useAuth } from '../../auth/AuthProvider'
import { PERMS } from '../../auth/perms'
import type { MtTarget } from '../../pages/maintenanceTypes'

export const MT_TARGET_KEY = 'archie-maintenance-target'
/** Parametro dell'indirizzo che sceglie il lato (link da notifiche, piani, scheda del device). */
export const MT_TARGET_PARAM = 'lato'

const read = (): MtTarget => { try { return localStorage.getItem(MT_TARGET_KEY) === 'device' ? 'device' : 'inventory' } catch { return 'inventory' } }
const save = (t: MtTarget) => { try { localStorage.setItem(MT_TARGET_KEY, t) } catch { /* niente */ } }
const fromParam = (v: string | null): MtTarget | null => (v === 'device' || v === 'inventory' ? v : null)

/** Suffisso per i link verso le pagine Manutenzione su un lato preciso: «lato=device». */
export const mtTargetQuery = (t: MtTarget | undefined | null) => `${MT_TARGET_PARAM}=${t === 'device' ? 'device' : 'inventory'}`

/** Lato scelto (IT Asset o Device): `?lato=` nell'indirizzo se c'è, altrimenti quello ricordato
 *  nel browser come nel Site Repository. Senza `device.view_device` si resta sugli inventari. */
export function useMtTarget(): [MtTarget, (t: MtTarget) => void, boolean] {
  const { hasPerm } = useAuth()
  const canDevices = hasPerm(PERMS.device.device.view)
  const [params, setParams] = useSearchParams()
  const urlTarget = fromParam(params.get(MT_TARGET_PARAM))
  const [pref, setPref] = React.useState<MtTarget>(() => { if (urlTarget) { save(urlTarget); return urlTarget } return read() })
  React.useEffect(() => { if (urlTarget) { setPref(urlTarget); save(urlTarget) } }, [urlTarget])
  const set = React.useCallback((t: MtTarget) => {
    setPref(t); save(t)
    // Scelta a mano: il parametro dell'indirizzo non serve più.
    setParams((p) => { if (!p.has(MT_TARGET_PARAM)) return p; const n = new URLSearchParams(p); n.delete(MT_TARGET_PARAM); return n }, { replace: true })
  }, [setParams])
  return [canDevices ? pref : 'inventory', set, canDevices]
}
