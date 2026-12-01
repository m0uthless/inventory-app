import * as React from 'react'
import {
  Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControl, InputLabel, MenuItem, Select, Stack, TextField, Typography,
} from '@mui/material'
import { api } from '@shared/api/client'
import { useToast } from '@shared/ui/toast'
import { apiErrorToMessage } from '@shared/api/error'

/** Nuova query / modifica (ripreso dalla pagina Query di prima, con il suggerimento dei parametri «:nome»). */

export type Language = {
  id: number
  key: string
  label: string
  color: string
  text_color: string
  sort_order: number
  is_active: boolean
}

export type QueryRow = {
  id: number
  title: string
  language: number | null
  language_key: string | null
  language_label: string | null
  language_color: string | null
  language_text_color: string | null
  body: string
  description?: string | null
  tags?: string[] | null
  use_count: number
  created_by_username?: string | null
  updated_by_username?: string | null
  updated_at?: string | null
}


type FormState = { title: string; language: number | ''; body: string; description: string; tags: string }
const EMPTY_FORM: FormState = { title: '', language: '', body: '', description: '', tags: '' }

export default function QueryFormDialog({ open, initial, languages, onClose, onSaved }: {
  open: boolean; initial?: QueryRow | null; languages: Language[]; onClose: () => void; onSaved: () => void
}) {
  const toast = useToast()
  const [form, setForm] = React.useState<FormState>(EMPTY_FORM)
  const [busy, setBusy] = React.useState(false)
  const [errors, setErrors] = React.useState<Partial<Record<keyof FormState, string>>>({})
  const isEdit = !!initial

  React.useEffect(() => {
    if (open) {
      if (initial) {
        setForm({ title: initial.title, language: initial.language ?? '', body: initial.body, description: initial.description ?? '', tags: (initial.tags ?? []).join(', ') })
      } else {
        const first = languages.find((l) => l.is_active)
        setForm({ ...EMPTY_FORM, language: first?.id ?? '' })
      }
      setErrors({})
    }
  }, [open, initial, languages])

  const set = (k: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((p) => ({ ...p, [k]: e.target.value }))

  const validate = () => {
    const errs: typeof errors = {}
    if (!form.title.trim()) errs.title = 'Titolo obbligatorio'
    if (!form.body.trim()) errs.body = 'Query obbligatoria'
    setErrors(errs)
    return Object.keys(errs).length === 0
  }

  const submit = async () => {
    if (!validate()) return
    setBusy(true)
    try {
      const payload = {
        title: form.title.trim(),
        language: form.language !== '' ? form.language : null,
        body: form.body,
        description: form.description.trim() || null,
        tags: form.tags.split(',').map((t) => t.trim()).filter(Boolean),
      }
      if (isEdit) {
        await api.patch(`/wiki-queries/${initial!.id}/`, payload)
        toast.success('Query aggiornata')
      } else {
        await api.post('/wiki-queries/', payload)
        toast.success('Query creata')
      }
      onSaved(); onClose()
    } catch (e) {
      toast.error(apiErrorToMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem' }}>{isEdit ? 'Modifica query' : 'Nuova query'}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 0.5 }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
            <TextField label="Titolo" value={form.title} onChange={set('title')} error={!!errors.title} helperText={errors.title} size="small" fullWidth autoFocus />
            <FormControl size="small" sx={{ minWidth: 160, flexShrink: 0 }}>
              <InputLabel>Linguaggio</InputLabel>
              <Select label="Linguaggio" value={form.language} onChange={(e) => setForm((p) => ({ ...p, language: e.target.value as number | '' }))}>
                <MenuItem value="">— nessuno —</MenuItem>
                {languages.filter((l) => l.is_active).map((l) => <MenuItem key={l.id} value={l.id}>{l.label}</MenuItem>)}
              </Select>
            </FormControl>
          </Stack>
          <TextField
            label="Query" value={form.body} onChange={set('body')} error={!!errors.body} helperText={errors.body}
            multiline minRows={6} maxRows={20} size="small" fullWidth
            inputProps={{ style: { fontFamily: 'ui-monospace,"Cascadia Code","Fira Code","Courier New",monospace', fontSize: '0.825rem', lineHeight: 1.65 } }}
          />
          <Typography sx={{ mt: -1, fontSize: 12, color: 'text.secondary' }}>Scrivi i valori da cambiare ogni volta come <Box component="code" sx={{ fontFamily: '"Geist Mono", monospace' }}>:nome</Box> (es. <Box component="code" sx={{ fontFamily: '"Geist Mono", monospace' }}>SYSDATE - :giorni</Box>): si compilano prima di copiare.</Typography>
          <TextField label="Descrizione (opzionale)" value={form.description} onChange={set('description')} multiline minRows={2} maxRows={5} size="small" fullWidth />
          <TextField label="Tag (separati da virgola)" value={form.tags} onChange={set('tags')} size="small" fullWidth placeholder="es. clienti, audit, ris" />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={busy}>Annulla</Button>
        <Button variant="contained" onClick={submit} disabled={busy}>
          {busy ? <CircularProgress size={16} sx={{ color: 'inherit' }} /> : isEdit ? 'Salva' : 'Crea'}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
