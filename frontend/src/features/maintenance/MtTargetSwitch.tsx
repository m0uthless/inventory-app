import { Box, ButtonBase } from '@mui/material'
import type { Theme } from '@mui/material/styles'

import { CampoIcon } from '../../ui/campo'
import type { MtTarget } from '../../pages/maintenanceTypes'
import { TARGET_LABEL } from '../assets/groupLabels'

const segSx = (on: boolean) => ({
  height: 30, px: 1.25, gap: 0.75, borderRadius: '6px', fontSize: 13, fontWeight: 550,
  color: on ? 'primary.main' : 'text.secondary', bgcolor: on ? 'archie.field' : 'transparent',
  '&:hover': { color: on ? 'primary.main' : 'text.primary', bgcolor: on ? 'archie.field' : 'archie.surface2' },
  '&.Mui-focusVisible': { boxShadow: (t: Theme) => t.palette.archie.focusRing },
})

/** Interruttore «IT Asset | Device» delle pagine Manutenzione (anteprima mtd-base, variante A):
 *  un lato alla volta; sull'altro, se ha scadute, il loro numero in rosso. */
export default function MtTargetSwitch({ value, onChange, otherOverdue }: { value: MtTarget; onChange: (t: MtTarget) => void; otherOverdue: number }) {
  return (
    <Box role="group" aria-label="Cosa mostrare" sx={{ display: 'inline-flex', gap: '2px', p: '3px', border: '1px solid', borderColor: 'divider', borderRadius: '9px', bgcolor: 'background.paper', flex: 'none' }}>
      {([['inventory', TARGET_LABEL.inventory, 'server'], ['device', TARGET_LABEL.device, 'activity']] as const).map(([k, l, icon]) => {
        const warn = k !== value && otherOverdue > 0
        return (
          <ButtonBase key={k} aria-pressed={value === k} onClick={() => { if (value !== k) onChange(k) }} sx={segSx(value === k)}>
            <CampoIcon name={icon} size={15} />{l}
            {warn ? (
              <Box component="span" aria-label={`${otherOverdue} scadute`} title={`${otherOverdue} scadute`} sx={{ minWidth: 18, height: 18, px: '5px', borderRadius: '9px', bgcolor: 'error.light', color: 'error.main', fontSize: 11, fontWeight: 650, lineHeight: '18px', textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>{otherOverdue}</Box>
            ) : null}
          </ButtonBase>
        )
      })}
    </Box>
  )
}
