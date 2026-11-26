import * as React from 'react'
import { Avatar, Box, Button, ButtonBase, CircularProgress, InputBase, Typography } from '@mui/material'
import { CampoIcon } from './CampoIcon'
import type { FeedFilter } from './useFeed'

/*
 * Card «Attività» delle finestre di lavoro: commenti e modifiche insieme, filtro nella fascia della card,
 * commenti a chat (i miei a destra) e la casella per scriverne uno nuovo.
 */

/** Filtro Tutto / Commenti / Modifiche, da mettere in `end` della card. */
export function FeedFilterTabs({ value, onChange, counts }: { value: FeedFilter; onChange: (v: FeedFilter) => void; counts: Record<FeedFilter, number> }) {
  return (
    <Box role="group" aria-label="Filtra attività" sx={{ display: 'inline-flex', gap: '2px', p: '2px', borderRadius: '7px', bgcolor: 'archie.neutralBg' }}>
      {([['all', 'Tutto'], ['cm', 'Commenti'], ['ev', 'Modifiche']] as const).map(([k, l]) => (
        <ButtonBase key={k} aria-pressed={value === k} onClick={() => onChange(k)} sx={{
          height: 24, px: 1, gap: 0.5, borderRadius: '5px', fontSize: 11.5, fontWeight: 550, color: value === k ? 'text.primary' : 'text.secondary',
          bgcolor: value === k ? 'background.paper' : 'transparent', boxShadow: value === k ? (th) => `0 1px 2px rgb(16 40 34 / .12), inset 0 0 0 1px ${th.palette.divider}` : 'none',
        }}>{l} {counts[k]}</ButtonBase>
      ))}
    </Box>
  )
}

/** Commento a chat: i miei a destra su campo sterile, firmati «Tu». */
export function ChatComment({ mine, initials, name, at, body }: { mine: boolean; initials: string; name: React.ReactNode; at: React.ReactNode; body: string }) {
  return (
    <Box data-mine={mine || undefined} sx={{ display: 'grid', gridTemplateColumns: mine ? '1fr 24px' : '24px 1fr', gap: 1, alignItems: 'start' }}>
      <Avatar sx={{ order: mine ? 2 : 0, width: 24, height: 24, fontSize: 9, fontWeight: 700, bgcolor: mine ? 'primary.main' : 'archie.field', color: mine ? 'primary.contrastText' : 'primary.main' }}>{initials}</Avatar>
      <Box sx={{ justifySelf: mine ? 'end' : 'start', maxWidth: { xs: '100%', sm: '85%' }, minWidth: 0, bgcolor: mine ? 'archie.field' : 'archie.surface2', border: '1px solid', borderColor: mine ? 'transparent' : 'divider', borderRadius: mine ? '10px 4px 10px 10px' : '4px 10px 10px 10px', px: 1.25, py: 1 }}>
        <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1.5, mb: 0.25 }}>
          <Typography sx={{ fontSize: 12, fontWeight: 600 }}>{mine ? 'Tu' : name}</Typography>
          <Typography sx={{ ml: 'auto', fontSize: 11, color: 'text.secondary', whiteSpace: 'nowrap' }}>{at}</Typography>
        </Box>
        <Typography sx={{ fontSize: 13, lineHeight: 1.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{body}</Typography>
      </Box>
    </Box>
  )
}

/** Riga di una modifica: chi, cosa, quando. */
export function FeedEvent({ actor, at, children }: { actor?: string | null; at: React.ReactNode; children: React.ReactNode }) {
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: '24px 1fr auto', gap: 1, alignItems: 'center', fontSize: 12, color: 'text.secondary', '& b': { color: 'text.primary', fontWeight: 600 } }}>
      <Box sx={{ display: 'grid', placeItems: 'center', color: 'text.disabled' }}><CampoIcon name="history" size={14} /></Box>
      <span><b>{actor || 'Sistema'}</b> {children}</span>
      <Box component="time" sx={{ fontSize: 11, whiteSpace: 'nowrap' }}>{at}</Box>
    </Box>
  )
}

/** Casella del nuovo commento (Ctrl+Invio per inviare). */
export function CommentComposer({ value, onChange, onSend, sending }: { value: string; onChange: (v: string) => void; onSend: () => void; sending: boolean }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: 1, mt: 2, pt: 2, borderTop: '1px solid', borderColor: 'divider' }}>
      <InputBase multiline minRows={2} maxRows={6} value={value} onChange={(e) => onChange(e.target.value)} disabled={sending}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) onSend() }}
        placeholder="Scrivi un commento… (Ctrl+Invio per inviare)" inputProps={{ 'aria-label': 'Scrivi un commento' }}
        sx={{ flex: 1, px: 1.25, py: 0.75, fontSize: 13, bgcolor: 'background.paper', border: '1px solid', borderColor: 'archie.borderStrong', borderRadius: '8px', '&.Mui-focused': { borderColor: 'primary.main', boxShadow: (th) => th.palette.archie.focusRing } }} />
      <Button variant="contained" onClick={onSend} disabled={!value.trim() || sending}>
        {sending ? <CircularProgress size={16} sx={{ color: 'inherit' }} /> : 'Commenta'}
      </Button>
    </Box>
  )
}
