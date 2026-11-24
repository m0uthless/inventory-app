import * as React from 'react'
import { Box, ButtonBase, Menu, MenuItem } from '@mui/material'
import type { Theme } from '@mui/material/styles'
import { CampoIcon } from './CampoIcon'

export type AreaMenuOption<K> = { key: K; label: string; mine?: boolean }

type Props<K> = {
  options: AreaMenuOption<K>[]
  value: K
  onChange: (key: K) => void
  /** Parola davanti alla scelta (default «Area»). */
  label?: string
}

/**
 * Scelta dell'area come menu compatto: sta nella linguetta accanto al titolo
 * (anteprima th-base, proposta D) al posto dei pulsanti affiancati.
 */
export function AreaMenu<K extends string | number>({ options, value, onChange, label = 'Area' }: Props<K>) {
  const [anchor, setAnchor] = React.useState<HTMLElement | null>(null)
  const cur = options.find((o) => o.key === value)
  const curLabel = cur ? (cur.label === 'Tutte' ? 'tutte' : cur.label) : '—'
  return (
    <>
      <ButtonBase aria-haspopup="menu" aria-expanded={Boolean(anchor)} aria-label={`${label}: ${curLabel}`} onClick={(e) => setAnchor(e.currentTarget)} sx={{
        height: 28, gap: 0.75, pl: 1.25, pr: 0.75, borderRadius: '6px', border: '1px solid', borderColor: 'divider', bgcolor: 'archie.surface2',
        fontSize: 12, fontWeight: 550, color: 'text.secondary', whiteSpace: 'nowrap',
        '&:hover': { borderColor: 'archie.borderStrong', color: 'text.primary' },
        '&.Mui-focusVisible': { boxShadow: (t: Theme) => t.palette.archie.focusRing },
      }}>
        {label}
        <Box component="b" sx={{ color: 'text.primary', fontWeight: 650 }}>{curLabel}</Box>
        <CampoIcon name="chevD" size={14} />
      </ButtonBase>
      <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)} slotProps={{ paper: { sx: { minWidth: 180, mt: 0.5 } } }}>
        {options.map((o) => (
          <MenuItem key={String(o.key)} selected={o.key === value} onClick={() => { setAnchor(null); if (o.key !== value) onChange(o.key) }} sx={{ gap: 1, fontSize: 13 }}>
            {o.label}
            {o.mine ? <Box component="small" sx={{ ml: 'auto', fontSize: 10, fontWeight: 600, color: 'primary.main', bgcolor: 'archie.field', borderRadius: '4px', px: 0.625 }}>la tua</Box> : null}
          </MenuItem>
        ))}
      </Menu>
    </>
  )
}
