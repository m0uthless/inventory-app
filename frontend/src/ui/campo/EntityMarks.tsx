import type { ReactNode } from 'react'
import { Box } from '@mui/material'
import { useStatusTokens } from '../../theme/AppThemeProvider'

/**
 * Colore di riconoscimento di un cliente (o di una persona): viene dall'id, quindi è lo
 * stesso in tutte le pagine. È un dato, come i colori dei committenti e dei vendor.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useIdentityColor() {
  const palette = useStatusTokens().clientChipPalette
  return (id: number | null | undefined) => palette[Math.abs(Number(id ?? 0)) % palette.length].color
}

/** Nome del cliente con il quadratino del suo colore (tabelle di Siti, Inventari, MI, Contatti). */
export function CustomerName({ id, name }: { id: number | null | undefined; name: ReactNode }) {
  const color = useIdentityColor()
  if (!name) return <Box component="span" sx={{ color: 'text.disabled' }}>—</Box>
  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, minWidth: 0, maxWidth: '100%' }}>
      <Box component="span" aria-hidden sx={{ width: 8, height: 8, borderRadius: '2px', flex: 'none', bgcolor: id != null ? color(id) : 'text.disabled' }} />
      <Box component="span" sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</Box>
    </Box>
  )
}

/** Numero di issue aperte che si accende: arancio fino a 2, rosso da 3; zero è un trattino. */
export function IssueCount({ n }: { n: number | null | undefined }) {
  if (!n) return <Box component="span" sx={{ color: 'text.disabled' }}>—</Box>
  const tone = n >= 3 ? 'error' : 'warning'
  return (
    <Box component="span" sx={{ display: 'inline-grid', placeItems: 'center', minWidth: 22, height: 20, px: 0.75, borderRadius: '5px', fontSize: 12, fontWeight: 650, fontVariantNumeric: 'tabular-nums', color: `${tone}.main`, bgcolor: `${tone}.light` }}>{n}</Box>
  )
}

/** Un dato che manca e va completato (senza contatto, senza indirizzo…): etichetta arancio. */
export function MissingChip({ children }: { children: ReactNode }) {
  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', height: 22, px: 1, borderRadius: '5px', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap', color: 'warning.main', bgcolor: 'warning.light' }}>{children}</Box>
  )
}
