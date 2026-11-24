import * as React from 'react'
import { Box, Button, ButtonBase, IconButton, InputBase, MenuItem, Select, Tooltip, Typography } from '@mui/material'
import CampaignRoundedIcon from '@mui/icons-material/CampaignRounded'
import AddRoundedIcon from '@mui/icons-material/AddRounded'
import EditRoundedIcon from '@mui/icons-material/EditRounded'
import DeleteRoundedIcon from '@mui/icons-material/DeleteRounded'
import ChevronLeftRoundedIcon from '@mui/icons-material/ChevronLeftRounded'
import { api } from '@shared/api/client'
import { apiErrorToMessage } from '@shared/api/error'
import { useToast } from '@shared/ui/toast'
import ConfirmDeleteDialog from '@shared/ui/ConfirmDeleteDialog'
import { useAuth } from '../../../auth/AuthProvider'
import type { Theme } from '@mui/material'
import WidgetShell, { WidgetNote } from './WidgetShell'

type Category = 'news' | 'warning' | 'maintenance'
type Announcement = { id: number; title: string; body: string; category: Category; created_by_name: string | null; created_at: string }
// Etichette: News in acciaio, Manutenzione in salvia, Avviso nel colore di stato "errore" (è un avviso).
const CAT: Record<Category, { label: string; ink: (t: Theme) => string; bg: (t: Theme) => string }> = {
  news: { label: 'News', ink: (t) => t.palette.archie.dash.acciaio.ink, bg: (t) => t.palette.archie.dash.acciaio.bg },
  warning: { label: 'Avviso', ink: (t) => t.palette.error.main, bg: (t) => t.palette.error.light },
  maintenance: { label: 'Manutenzione', ink: (t) => t.palette.archie.dash.salvia.ink, bg: (t) => t.palette.archie.dash.salvia.bg },
}
const fmt = (s: string) => new Date(s).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })
const fieldSx = { width: '100%', fontSize: 13, px: 1, py: 0.5, borderRadius: '6px', bgcolor: 'background.paper', border: '1px solid', borderColor: 'divider', '&.Mui-focused': { borderColor: 'primary.main' } } as const

function Form({ initial, onSave, onCancel }: { initial?: Partial<Announcement>; onSave: (d: { title: string; body: string; category: Category }) => Promise<void>; onCancel: () => void }) {
  const [title, setTitle] = React.useState(initial?.title ?? '')
  const [body, setBody] = React.useState(initial?.body ?? '')
  const [category, setCategory] = React.useState<Category>(initial?.category ?? 'news')
  const [saving, setSaving] = React.useState(false)
  const save = async () => { if (!title.trim()) return; setSaving(true); try { await onSave({ title: title.trim(), body: body.trim(), category }) } finally { setSaving(false) } }
  return (
    <Box sx={{ display: 'grid', gap: 0.75, p: 1.25, borderRadius: '10px', bgcolor: 'background.paper' }}>
      <Box sx={{ display: 'flex', gap: 0.75 }}>
        <Select size="small" value={category} onChange={(e) => setCategory(e.target.value as Category)} sx={{ fontSize: 12.5, height: 30, minWidth: 128 }} inputProps={{ 'aria-label': 'Categoria' }}>
          {Object.entries(CAT).map(([k, v]) => <MenuItem key={k} value={k} sx={{ fontSize: 12.5 }}>{v.label}</MenuItem>)}
        </Select>
        <InputBase autoFocus placeholder="Titolo" value={title} onChange={(e) => setTitle(e.target.value)} inputProps={{ 'aria-label': 'Titolo' }} sx={fieldSx} />
      </Box>
      <InputBase multiline minRows={2} maxRows={4} placeholder="Testo della comunicazione" value={body} onChange={(e) => setBody(e.target.value)} inputProps={{ 'aria-label': 'Testo' }} sx={fieldSx} />
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 0.75 }}>
        <Button size="small" color="inherit" onClick={onCancel} disabled={saving}>Annulla</Button>
        <Button size="small" variant="contained" onClick={() => void save()} disabled={saving || !title.trim()}>Pubblica</Button>
      </Box>
    </Box>
  )
}

const excerpt = (body: string) => body.split('\n').find((l) => l.trim())?.trim() ?? ''
const catChip = (c: Category) => (
  <Box component="span" sx={{ flex: 'none', fontSize: 10.5, fontWeight: 650, lineHeight: '18px', px: 0.75, borderRadius: '5px', whiteSpace: 'nowrap', color: (CAT[c] ?? CAT.news).ink, bgcolor: (CAT[c] ?? CAT.news).bg }}>{CAT[c]?.label ?? c}</Box>
)
const EASE = 'cubic-bezier(.2,.8,.2,1)'

/**
 * Comunicazioni (variante C · Bacheca con lettura, anteprima design-previews/ann-base.html):
 * elenco compatto con titolo e prima riga; un clic fa scorrere dentro il widget la comunicazione
 * intera, «Tutte» torna all'elenco. Lo staff aggiunge, modifica, elimina.
 */
export default function AnnouncementsWidget() {
  const { hasPerm } = useAuth()
  const isStaff = hasPerm('core.change_announcement') // H-04: stesso permesso richiesto dal backend
  const toast = useToast()
  const [items, setItems] = React.useState<Announcement[] | null>(null)
  const [adding, setAdding] = React.useState(false)
  const [readId, setReadId] = React.useState<number | null>(null)
  const [readerOpen, setReaderOpen] = React.useState(false)
  const [editing, setEditing] = React.useState(false)
  const [deleteId, setDeleteId] = React.useState<number | null>(null)
  const [busy, setBusy] = React.useState(false)
  const backRef = React.useRef<HTMLButtonElement | null>(null)
  const listRefs = React.useRef(new Map<number, HTMLButtonElement>())
  const load = React.useCallback(() => {
    api.get<{ results: Announcement[] }>('/announcements/', { params: { page_size: 10 } }).then((r) => setItems(r.data.results)).catch(() => setItems([]))
  }, [])
  React.useEffect(() => { load() }, [load])
  const run = async (fn: () => Promise<unknown>) => { try { await fn(); load(); return true } catch (e) { toast.error(apiErrorToMessage(e)); return false } }

  const reading = items?.find((a) => a.id === readId) ?? null
  const open = (id: number) => { setReadId(id); setEditing(false); requestAnimationFrame(() => setReaderOpen(true)) }
  const close = () => {
    const id = readId
    setReaderOpen(false); setEditing(false)
    window.setTimeout(() => { setReadId(null); if (id != null) listRefs.current.get(id)?.focus() }, 260)
  }
  React.useEffect(() => { if (readerOpen) backRef.current?.focus() }, [readerOpen])
  // La comunicazione letta è stata eliminata: si torna all'elenco.
  React.useEffect(() => { if (readId != null && items && !reading) { setReaderOpen(false); setReadId(null) } }, [items, readId, reading])

  return (
    <WidgetShell tone="acciaio" icon={CampaignRoundedIcon} title="Comunicazioni"
      extra={items?.length ? <Typography component="span" sx={{ fontSize: 12, fontWeight: 600, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{items.length}</Typography> : null}
      actions={isStaff && !adding ? <Tooltip title="Nuova comunicazione"><IconButton size="small" aria-label="Nuova comunicazione" onClick={() => setAdding(true)} sx={{ width: 26, height: 26, color: (t) => t.palette.archie.dash.acciaio.ink }}><AddRoundedIcon sx={{ fontSize: 18 }} /></IconButton></Tooltip> : null}
      bodySx={{ px: 1, pb: 0.5 }}>
      {/* Elenco che scorre, con la sfumatura in fondo che dice «ce ne sono altre». */}
      <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', scrollbarWidth: 'thin', display: 'flex', flexDirection: 'column', gap: 0.25, pb: 1.5,
        maskImage: 'linear-gradient(to bottom, #000 calc(100% - 20px), transparent)', WebkitMaskImage: 'linear-gradient(to bottom, #000 calc(100% - 20px), transparent)' }}>
      {adding ? <Box sx={{ px: 1 }}><Form onCancel={() => setAdding(false)} onSave={async (d) => { if (await run(() => api.post('/announcements/', d))) setAdding(false) }} /></Box> : null}
      {!items ? <Box sx={{ px: 1 }}><WidgetNote>Caricamento…</WidgetNote></Box> : !items.length && !adding ? <Box sx={{ px: 1 }}><WidgetNote>Nessuna comunicazione.</WidgetNote></Box> : items.map((a) => (
        <ButtonBase key={a.id} ref={(el: HTMLButtonElement | null) => { if (el) listRefs.current.set(a.id, el); else listRefs.current.delete(a.id) }}
          onClick={() => open(a.id)} aria-label={`Leggi: ${a.title}`}
          sx={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', columnGap: 1.25, rowGap: '2px', justifyItems: 'stretch', textAlign: 'left', px: 1.25, py: 1, borderRadius: '10px', flex: 'none',
            '&:hover': { bgcolor: 'archie.surface2' }, '&.Mui-focusVisible': { boxShadow: (t) => t.palette.archie.focusRing } }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.875, minWidth: 0 }}>
            {catChip(a.category)}
            <Typography component="span" noWrap sx={{ fontSize: 13, fontWeight: 600, minWidth: 0 }}>{a.title}</Typography>
          </Box>
          <Typography component="span" sx={{ fontSize: 11.5, color: 'archie.textFaint', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{fmt(a.created_at)}</Typography>
          {a.body ? <Typography component="span" noWrap sx={{ gridColumn: '1 / -1', fontSize: 12, color: 'text.secondary' }}>{excerpt(a.body)}</Typography> : null}
        </ButtonBase>
      ))}
      </Box>

      {reading ? (
        <Box role="region" aria-label={`Comunicazione: ${reading.title}`} aria-hidden={!readerOpen}
          onKeyDown={(e) => { if (e.key === 'Escape' && !editing) { e.stopPropagation(); close() } }}
          sx={{ position: 'absolute', inset: 0, zIndex: 2, bgcolor: 'background.paper', display: 'flex', flexDirection: 'column',
            transform: readerOpen ? 'none' : 'translateX(100%)', transition: `transform .26s ${EASE}`, '@media (prefers-reduced-motion: reduce)': { transition: 'none' } }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: 1, pt: 1.25, pb: 0.5, flex: 'none' }}>
            <ButtonBase ref={backRef} onClick={close} aria-label="Torna a tutte le comunicazioni"
              sx={{ gap: 0.25, height: 28, pl: 0.5, pr: 1, borderRadius: '7px', fontSize: 12.5, fontWeight: 600, color: 'primary.main', '&:hover': { bgcolor: 'archie.field' }, '&.Mui-focusVisible': { boxShadow: (t) => t.palette.archie.focusRing } }}>
              <ChevronLeftRoundedIcon sx={{ fontSize: 18 }} />Tutte
            </ButtonBase>
            <Box sx={{ flex: 1 }} />
            {isStaff && !editing ? (
              <>
                <Tooltip title="Modifica"><IconButton size="small" aria-label={`Modifica ${reading.title}`} onClick={() => setEditing(true)} sx={{ width: 26, height: 26 }}><EditRoundedIcon sx={{ fontSize: 15 }} /></IconButton></Tooltip>
                <Tooltip title="Elimina"><IconButton size="small" aria-label={`Elimina ${reading.title}`} onClick={() => setDeleteId(reading.id)} sx={{ width: 26, height: 26, '&:hover': { color: 'error.main' } }}><DeleteRoundedIcon sx={{ fontSize: 15 }} /></IconButton></Tooltip>
              </>
            ) : null}
          </Box>
          <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', scrollbarWidth: 'thin', px: 2, pb: 1.75, display: 'grid', gap: 0.75, alignContent: 'start' }}>
            {editing ? (
              <Form initial={reading} onCancel={() => setEditing(false)} onSave={async (d) => { if (await run(() => api.patch(`/announcements/${reading.id}/`, d))) setEditing(false) }} />
            ) : (
              <>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  {catChip(reading.category)}
                  <Typography component="span" sx={{ fontSize: 11.5, color: 'archie.textFaint' }}>{reading.created_by_name ? `${reading.created_by_name} · ` : ''}{fmt(reading.created_at)}</Typography>
                </Box>
                <Typography component="h3" sx={{ fontSize: 15, fontWeight: 650, lineHeight: 1.3 }}>{reading.title}</Typography>
                {reading.body ? <Typography sx={{ fontSize: 12.5, lineHeight: 1.55, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{reading.body}</Typography> : null}
              </>
            )}
          </Box>
        </Box>
      ) : null}

      <ConfirmDeleteDialog open={deleteId !== null} onClose={() => setDeleteId(null)} busy={busy} title="Eliminare la comunicazione?" description="La comunicazione sparisce dalla Dashboard di tutti."
        onConfirm={async () => { if (deleteId === null) return; setBusy(true); if (await run(() => api.delete(`/announcements/${deleteId}/`))) setDeleteId(null); setBusy(false) }} />
    </WidgetShell>
  )
}
