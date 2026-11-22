import * as React from 'react'

import { useAuth } from '../../auth/AuthProvider'
import { PERMS } from '../../auth/perms'
import type { MtTarget } from '../../pages/maintenanceTypes'

export const MT_TARGET_KEY = 'archie-maintenance-target'

const read = (): MtTarget => { try { return localStorage.getItem(MT_TARGET_KEY) === 'device' ? 'device' : 'inventory' } catch { return 'inventory' } }

/** Lato scelto (IT Asset o Device), ricordato nel browser come nel Site Repository.
 *  Senza `device.view_device` si resta sugli inventari. */
export function useMtTarget(): [MtTarget, (t: MtTarget) => void, boolean] {
  const { hasPerm } = useAuth()
  const canDevices = hasPerm(PERMS.device.device.view)
  const [pref, setPref] = React.useState<MtTarget>(read)
  const set = React.useCallback((t: MtTarget) => {
    setPref(t)
    try { localStorage.setItem(MT_TARGET_KEY, t) } catch { /* niente */ }
  }, [])
  return [canDevices ? pref : 'inventory', set, canDevices]
}
