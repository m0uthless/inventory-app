import { usePublicSettings } from '../settings/publicSettings'
import * as React from 'react'
import { Box, Button, CircularProgress, Typography } from '@mui/material'
import { api } from '@shared/api/client'
import { apiErrorToMessage } from '@shared/api/error'
import { useToast } from '@shared/ui/toast'

import { CampoDialog, CampoIcon, FileTiles, fmtBytes } from '../../ui/campo'

export type IssueAttachment = {
  id: number; name: string; size: number; mime_type: string; from_task: boolean; url: string
  uploaded_by_name: string | null; created_at: string
}

// 25 MB meno un margine per le intestazioni della richiesta multipart (limite di nginx).
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024 - 64 * 1024

/**
 * Allegati della issue (spec 2026-11-20): elenco, «Allega file» o trascinamento, togli con conferma.
 * Quelli ereditati da un task di area sono file del Drive («[Task] …») e si aprono dal Drive.
 */
export default function IssueAttachments({ issueId, canEdit, onChanged, onCount }: { issueId: number; canEdit: boolean; onChanged?: () => void; onCount?: (n: number) => void }) {
  // Limite dalle Impostazioni di Archie › Allegati (tetto 25 MB, il limite di nginx).
  const maxMb = usePublicSettings().upload_max_mb.issue
  const maxBytes = Math.min(maxMb * 1024 * 1024, MAX_UPLOAD_BYTES)
  const toast = useToast()
  const [rows, setRows] = React.useState<IssueAttachment[] | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [over, setOver] = React.useState(false)
  const [toDelete, setToDelete] = React.useState<IssueAttachment | null>(null)
  const inputRef = React.useRef<HTMLInputElement>(null)

  const load = React.useCallback(() => {
    api.get<IssueAttachment[]>(`/issues/${issueId}/attachments/`).then((r) => { setRows(r.data); onCount?.(r.data.length) }).catch(() => setRows([]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [issueId])
  React.useEffect(() => { setRows(null); load() }, [load])

  const upload = async (files: FileList | File[] | null) => {
    const list = Array.from(files ?? [])
    if (!list.length || busy) return
    // Prima dell'invio: oltre il limite il server rifiuta (e nginx oltre 25 MB con un errore generico).
    const big = list.find((f) => f.size > maxBytes)
    if (big) { toast.error(`«${big.name}» supera i ${maxMb} MB: caricalo nel Drive o su OneDrive.`); if (inputRef.current) inputRef.current.value = ''; return }
    setBusy(true)
    let done = 0
    try {
      // Un file per richiesta: insieme si sommerebbero oltre il limite della richiesta.
      for (const f of list) {
        const body = new FormData()
        body.append('file', f)
        await api.post(`/issues/${issueId}/attachments/`, body)
        done++
      }
      toast.success(done === 1 ? 'File allegato' : `${done} file allegati`)
    } catch (e) { toast.error(apiErrorToMessage(e)) } finally {
      setBusy(false)
      if (inputRef.current) inputRef.current.value = ''
      if (done) { load(); onChanged?.() }
    }
  }
  const remove = async () => {
    if (!toDelete) return
    setBusy(true)
    try {
      await api.delete(`/issues/${issueId}/attachments/${toDelete.id}/`)
      toast.success('Allegato tolto'); setToDelete(null); load(); onChanged?.()
    } catch (e) { toast.error(apiErrorToMessage(e)) } finally { setBusy(false) }
  }

  return (
    <Box sx={{ display: 'grid', gap: 1 }}>
      {rows === null ? <CircularProgress size={18} /> : rows.length ? (
        <FileTiles items={rows.map((a) => ({
          key: a.id, name: a.name, url: a.url, mime: a.mime_type,
          meta: `${fmtBytes(a.size)} · ${a.from_task ? 'dal task di area' : a.uploaded_by_name ?? '—'}`,
          onDelete: canEdit ? () => setToDelete(a) : undefined,
        }))} />
      ) : <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>Nessun allegato.</Typography>}

      {canEdit ? (
        <Box data-testid="attach-drop"
          onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); void upload(e.dataTransfer?.files ?? null) }}
          sx={{ display: 'flex', alignItems: 'center', gap: 1, p: '10px 12px', borderRadius: '8px', border: '1px dashed', borderColor: over ? 'primary.main' : 'archie.borderStrong', bgcolor: over ? 'archie.field' : 'transparent' }}>
          {busy ? <CircularProgress size={16} /> : <CampoIcon name="upload" size={18} />}
          <Typography sx={{ fontSize: 12.5, color: 'text.secondary', flex: 1 }}>Trascina qui screenshot, log o documenti (fino a {maxMb} MB)</Typography>
          <Button size="small" variant="outlined" component="label" disabled={busy}>
            Allega file
            <input ref={inputRef} hidden type="file" multiple aria-label="Allega file"
              accept=".pdf,.png,.jpg,.jpeg,.gif,.webp,.txt,.log,.csv,.zip,.docx,.xlsx" onChange={(e) => void upload(e.target.files)} />
          </Button>
        </Box>
      ) : null}

      <CampoDialog open={Boolean(toDelete)} onClose={() => setToDelete(null)} title="Togliere l'allegato?" width={420} busy={busy} labelId="issue-att-del-title"
        sub={toDelete?.from_task ? 'Il file resta nel Drive: si toglie solo dalla issue.' : 'Il file viene cancellato.'}
        footer={<><Button onClick={() => setToDelete(null)} disabled={busy}>Annulla</Button><Button variant="contained" color="error" onClick={() => void remove()} disabled={busy}>Togli</Button></>}>
        <Typography sx={{ fontSize: 13 }}>{toDelete?.name}</Typography>
      </CampoDialog>
    </Box>
  )
}
