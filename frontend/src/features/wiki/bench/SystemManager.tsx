import * as React from 'react'
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, TextField, Tooltip, Typography, Box } from '@mui/material'
import { api } from '@shared/api/client'
import { apiErrorToMessage } from '@shared/api/error'
import { useToast } from '@shared/ui/toast'
import { CampoIcon } from '../../../ui/campo'
import type { WikiSystem } from './model'

/**
 * Gestione dei sistemi della Wiki (card «Sistemi» del banco): nome e una riga di descrizione, in ordine.
 * Eliminando un sistema le sue pagine restano, senza sistema.
 */
export default function SystemManager({ open, systems, onClose, onChanged }: { open: boolean; systems: WikiSystem[]; onClose: () => void; onChanged: () => void }) {
  const toast = useToast()
  const [rows, setRows] = React.useState<WikiSystem[]>([])
  const [name, setName] = React.useState('')
  const [desc, setDesc] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  React.useEffect(() => { if (open) { setRows(systems.map((s) => ({ ...s }))); setName(''); setDesc('') } }, [open, systems])

  const add = async () => {
    if (!name.trim()) return
    setBusy(true)
    try {
      await api.post('/wiki-systems/', { name: name.trim(), description: desc.trim(), sort_order: (systems.at(-1)?.sort_order ?? 0) + 10 })
      toast.success(`Sistema «${name.trim()}» aggiunto`); setName(''); setDesc(''); onChanged()
    } catch (e) { toast.error(apiErrorToMessage(e)) } finally { setBusy(false) }
  }
  const save = async (s: WikiSystem) => {
    const orig = systems.find((x) => x.id === s.id)
    if (!orig || (orig.name === s.name && (orig.description ?? '') === (s.description ?? ''))) return
    if (!s.name.trim()) { toast.error('Il nome è obbligatorio.'); return }
    try { await api.patch(`/wiki-systems/${s.id}/`, { name: s.name.trim(), description: (s.description ?? '').trim() }); toast.success('Sistema aggiornato'); onChanged() } catch (e) { toast.error(apiErrorToMessage(e)) }
  }
  const remove = async (s: WikiSystem) => {
    try { await api.delete(`/wiki-systems/${s.id}/`); toast.success(`«${s.name}» tolto: le sue pagine restano senza sistema`); onChanged() } catch (e) { toast.error(apiErrorToMessage(e)) }
  }
  const set = (id: number, patch: Partial<WikiSystem>) => setRows((r) => r.map((x) => (x.id === id ? { ...x, ...patch } : x)))

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ fontWeight: 650, fontSize: 16 }}>Sistemi della Wiki</DialogTitle>
      <DialogContent>
        <Typography sx={{ fontSize: 12.5, color: 'text.secondary', mb: 1.5 }}>Le pagine si legano a un sistema da «Modifica». Le modifiche al nome si salvano uscendo dal campo.</Typography>
        <Box sx={{ display: 'grid', gap: 1 }}>
          {rows.map((s) => (
            <Box key={s.id} sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.3fr) 32px', gap: 1, alignItems: 'center' }}>
              <TextField size="small" value={s.name} onChange={(e) => set(s.id, { name: e.target.value })} onBlur={() => void save(s)} slotProps={{ htmlInput: { 'aria-label': `Nome di ${s.name}` } }} />
              <TextField size="small" value={s.description ?? ''} placeholder="Produttore, a cosa serve" onChange={(e) => set(s.id, { description: e.target.value })} onBlur={() => void save(s)} slotProps={{ htmlInput: { 'aria-label': `Descrizione di ${s.name}` } }} />
              <Tooltip title="Togli il sistema"><IconButton size="small" aria-label={`Togli ${s.name}`} onClick={() => void remove(s)}><CampoIcon name="trash" size={15} /></IconButton></Tooltip>
            </Box>
          ))}
          <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.3fr) auto', gap: 1, alignItems: 'center', mt: rows.length ? 1 : 0, pt: rows.length ? 1.5 : 0, borderTop: rows.length ? '1px solid' : 0, borderColor: 'divider' }}>
            <TextField size="small" value={name} placeholder="Nuovo sistema (es. IntelliSpace PACS 4.4)" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void add() }} slotProps={{ htmlInput: { 'aria-label': 'Nome del nuovo sistema' } }} />
            <TextField size="small" value={desc} placeholder="Produttore, a cosa serve" onChange={(e) => setDesc(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void add() }} slotProps={{ htmlInput: { 'aria-label': 'Descrizione del nuovo sistema' } }} />
            <Button variant="contained" disabled={busy || !name.trim()} onClick={() => void add()}>Aggiungi</Button>
          </Box>
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}><Button onClick={onClose}>Chiudi</Button></DialogActions>
    </Dialog>
  )
}
