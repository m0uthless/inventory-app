import type { ReactNode } from 'react'
import { Box, ButtonBase } from '@mui/material'
import type { Theme } from '@mui/material/styles'
import { CampoIcon, type CampoIconName } from './CampoIcon'

export type ScopeOption<K extends string> = { key: K; label: string; icon?: CampoIconName; badge?: ReactNode }

type Props<K extends string> = {
  options: readonly ScopeOption<K>[]
  value: K
  onChange: (key: K) => void
  label: string
  /** Contenuto dopo le opzioni, nella stessa fascia (es. il campo di ricerca del Site Repository). */
  children?: ReactNode
}

/**
 * Selettore dell'ambito della pagina (anteprima th-base, «HCIS/MI in verde»):
 * fascia nel verde della selezione, senza bordi, con la scelta come pastiglia
 * piena. Solo per scelte che cambiano tutto quello che la pagina mostra; per
 * i valori dei moduli si usano i controlli normali.
 */
export function ScopeSwitch<K extends string>({ options, value, onChange, label, children }: Props<K>) {
  return (
    <Box sx={{
      display: 'inline-flex', alignItems: 'center', minHeight: 38, p: '3px', gap: '2px', flex: children ? '1 1 auto' : 'none', minWidth: 0,
      bgcolor: 'archie.field', borderRadius: '10px', border: '1px solid transparent',
      transition: 'border-color .15s, background-color .15s, box-shadow .15s',
      ...(children && {
        cursor: 'text', pr: 1.5,
        '&:hover': { borderColor: (t: Theme) => `color-mix(in srgb, ${t.palette.primary.main} 30%, transparent)` },
        '&:focus-within': { bgcolor: 'background.paper', borderColor: 'primary.main', boxShadow: (t: Theme) => t.palette.archie.focusRing },
      }),
    }}>
      <Box role="group" aria-label={label} sx={{ display: 'inline-flex', gap: '2px', flex: 'none' }}>
        {options.map((o) => {
          const on = o.key === value
          return (
            <ButtonBase key={o.key} aria-pressed={on} onClick={() => { if (!on) onChange(o.key) }} sx={{
              height: 32, px: 1.5, gap: 0.75, borderRadius: '7px', fontSize: 13, whiteSpace: 'nowrap',
              fontWeight: on ? 650 : 600, color: on ? 'primary.contrastText' : 'primary.main', bgcolor: on ? 'primary.main' : 'transparent',
              '&:hover': { bgcolor: on ? 'primary.main' : (t: Theme) => `color-mix(in srgb, ${t.palette.primary.main} 10%, transparent)` },
              '&.Mui-focusVisible': { boxShadow: (t: Theme) => t.palette.archie.focusRing },
            }}>
              {o.icon ? <CampoIcon name={o.icon} size={15} /> : null}{o.label}{o.badge}
            </ButtonBase>
          )
        })}
      </Box>
      {children}
    </Box>
  )
}
