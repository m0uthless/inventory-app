/* eslint-disable react-refresh/only-export-components */
import { Box } from '@mui/material'
import { CampoIcon } from '../../ui/campo'

/** 2026-11-30 → 30/11/2026 */
export const dIt = (d?: string | null) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '')

/** Giorni da oggi a una data ISO (negativo se passata). */
export const daysTo = (d: string) =>
  Math.round((new Date(d.slice(0, 10) + 'T00:00:00').getTime() - new Date(new Date().toDateString()).getTime()) / 864e5)

/** Finestra di "in scadenza" (allineata a CONTRACT_EXPIRING_DAYS nel backend). */
export const EXPIRING_DAYS = 60

export function ClockIcon({ size = 14 }: { size?: number }) {
  return <CampoIcon name="clock" size={size} bold />
}

/** Scadenza vicina: orologio + data in arancione, senza riquadro. */
export function ExpiryMark({ date, title }: { date: string; title?: string | null }) {
  const n = daysTo(date)
  return (
    <Box component="span" title={`${title ? title + ' · ' : ''}scade tra ${n} ${n === 1 ? 'giorno' : 'giorni'}`}
      sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.625, fontSize: 12, fontWeight: 600, color: 'warning.main', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
      <ClockIcon />{dIt(date)}
    </Box>
  )
}
