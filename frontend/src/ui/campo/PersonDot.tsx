import { Box } from '@mui/material'

/**
 * Colori di riconoscimento delle persone: sono un dato (come i colori dei committenti), non
 * decorazione. Il colore viene dall'id dell'utente, quindi è sempre lo stesso in tutte le pagine.
 */
const PERSON_COLORS = ['#2f7f6d', '#4a48a6', '#1d6f86', '#9a5b00', '#a3366e', '#3b6fb6', '#6b7a2a', '#8a4b2f']

// Iniziali dalle parole con lettere ("Archie (root)" → AR).
const initials = (name: string) => name.split(/\s+/).map((w) => w.replace(/[^\p{L}]/gu, '')).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?'

/** Persona assegnata: pallino con le iniziali nel suo colore e il nome; nessuno = pallino tratteggiato. */
export function PersonDot({ id, name, emptyLabel }: { id: number | null | undefined; name: string | null | undefined; emptyLabel: string }) {
  const has = Boolean(name)
  const color = PERSON_COLORS[Math.abs(Number(id ?? 0)) % PERSON_COLORS.length]
  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 1, minWidth: 0, fontSize: 13, color: has ? 'text.primary' : 'text.disabled' }}>
      <Box component="span" aria-hidden sx={{
        flex: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 22, height: 22, lineHeight: 1, boxSizing: 'border-box', borderRadius: '50%', fontSize: 9.5, fontWeight: 700, letterSpacing: 0,
        ...(has ? { bgcolor: color, color: '#fff' } : { border: '1.5px dashed', borderColor: 'archie.borderStrong', color: 'text.disabled' }),
      }}>{has ? initials(name!) : '?'}</Box>
      <Box component="span" sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{has ? name : emptyLabel}</Box>
    </Box>
  )
}
