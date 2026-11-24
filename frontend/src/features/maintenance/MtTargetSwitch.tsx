import { Box } from '@mui/material'

import { ScopeSwitch } from '../../ui/campo'
import type { MtTarget } from '../../pages/maintenanceTypes'
import { TARGET_LABEL } from '../assets/groupLabels'

/** Interruttore «HCIS | MI» delle pagine Manutenzione: il selettore d'ambito verde
 *  (anteprima th-base); sul lato non scelto, se ha scadute, il loro numero in rosso. */
export default function MtTargetSwitch({ value, onChange, otherOverdue }: { value: MtTarget; onChange: (t: MtTarget) => void; otherOverdue: number }) {
  const badge = (k: MtTarget) => (k !== value && otherOverdue > 0 ? (
    <Box component="span" aria-label={`${otherOverdue} scadute`} title={`${otherOverdue} scadute`} sx={{ minWidth: 18, height: 18, px: '5px', borderRadius: '9px', bgcolor: 'error.light', color: 'error.main', fontSize: 11, fontWeight: 650, lineHeight: '18px', textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>{otherOverdue}</Box>
  ) : undefined)
  return (
    <ScopeSwitch<MtTarget> label="Cosa mostrare" value={value} onChange={onChange} options={[
      { key: 'inventory', label: TARGET_LABEL.inventory, icon: 'server', badge: badge('inventory') },
      { key: 'device', label: TARGET_LABEL.device, icon: 'activity', badge: badge('device') },
    ]} />
  )
}
