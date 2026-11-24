import { Box } from '@mui/material'
import { CampoIcon } from './CampoIcon'

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/**
 * Scadenza come etichetta (anteprima itv-base, «Scadenze e persone»): rossa con la sveglia se
 * è passata, arancio se è oggi, azzurra se cade nei prossimi 7 giorni, testo normale più avanti.
 * Su un elemento chiuso è sempre testo normale.
 */
export function DueChip({ date, open, lateWord = 'scaduta' }: { date: string | null | undefined; open: boolean; lateWord?: string }) {
  if (!date) return <Box component="span" sx={{ color: 'text.disabled' }}>—</Box>
  const today = iso(new Date())
  const week = new Date(); week.setDate(week.getDate() + 7)
  const d = date.slice(0, 10)
  const [y, m, dd] = d.split('-')
  const short = `${dd}/${m}`
  const state = !open ? null : d < today ? 'late' : d === today ? 'today' : d <= iso(week) ? 'week' : null
  if (!state) return <Box component="span" sx={{ fontVariantNumeric: 'tabular-nums' }} title={`${dd}/${m}/${y}`}>{short}</Box>
  const tone = state === 'late' ? 'error' : state === 'today' ? 'warning' : 'info'
  return (
    <Box component="span" title={`${dd}/${m}/${y}`} sx={{
      display: 'inline-flex', alignItems: 'center', gap: 0.5, height: 22, px: 1, borderRadius: 11, fontSize: 12, fontWeight: 600,
      fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', color: `${tone}.main`, bgcolor: `${tone}.light`,
    }}>
      {state !== 'week' ? <CampoIcon name="alarm" size={12} /> : null}
      {short}{state === 'late' ? ` · ${lateWord}` : state === 'today' ? ' · oggi' : ''}
    </Box>
  )
}
