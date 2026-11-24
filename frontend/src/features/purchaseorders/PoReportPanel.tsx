import * as React from 'react'
import { Box, Button, IconButton, Tooltip, Typography } from '@mui/material'
import { api } from '@shared/api/client'
import { apiErrorToMessage } from '@shared/api/error'
import ConfirmActionDialog from '@shared/ui/ConfirmActionDialog'
import { useToast } from '@shared/ui/toast'
import { CampoIcon, RecordEmpty, RecordSection } from '../../ui/campo'
import type { PurchaseOrderDetail } from './types'

/*
 * Riquadro «Rapporto d'intervento» della finestra del PO: stato (firmato / richiesto / niente), chi e quando,
 * PDF del firmato e le azioni dell'ufficio. Le azioni passano dalle API del PO e il server resta l'autorità
 * (area, permessi): `editable` serve solo a non mostrare pulsanti che finirebbero in 403.
 */

const fmt = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '')

type Action = 'request-report' | 'cancel-report-request' | 'signed-report/trash' | 'signed-report/restore'

export default function PoReportPanel({ detail: d, editable, onChanged }: { detail: PurchaseOrderDetail; editable: boolean; onChanged: () => void }) {
  const toast = useToast()
  const [busy, setBusy] = React.useState<Action | null>(null)
  const [confirmTrash, setConfirmTrash] = React.useState(false)
  const signed = d.signed_report
  const req = d.report_request

  const run = async (action: Action, ok: string) => {
    setBusy(action)
    try {
      await api.post(`/purchase-order-entries/${d.id}/${action}/`)
      toast.success(ok)
      setConfirmTrash(false)
      onChanged()
    } catch (e) {
      toast.error(apiErrorToMessage(e))
    } finally {
      setBusy(null)
    }
  }

  const noFollower = !d.followed_by
  return (
    <RecordSection title="Rapporto d'intervento">
      {signed ? (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography sx={{ fontSize: 13, fontWeight: 600 }}>Firmato · {signed.company_label} n. {signed.number}</Typography>
            <Typography sx={{ fontSize: 11.5, color: 'text.secondary' }}>
              {fmt(signed.signed_at)}{signed.customer_signer_name ? ` · firmato da ${signed.customer_signer_name}` : ''}
            </Typography>
          </Box>
          {signed.pdf_url ? (
            <Tooltip title="Apri il PDF"><IconButton size="small" aria-label="Apri il PDF" onClick={() => window.open(signed.pdf_url ?? '', '_blank', 'noopener')}><CampoIcon name="file" size={16} /></IconButton></Tooltip>
          ) : null}
          {editable ? <Button size="small" color="error" disabled={busy != null} onClick={() => setConfirmTrash(true)} startIcon={<CampoIcon name="trash" size={14} />}>Sposta nel Cestino</Button> : null}
        </Box>
      ) : req ? (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography sx={{ fontSize: 13, fontWeight: 600 }}>Richiesto · {req.assigned_to_name || 'tecnico'}</Typography>
            <Typography sx={{ fontSize: 11.5, color: 'text.secondary' }}>
              {req.requested_by_name ? `Richiesto da ${req.requested_by_name}` : 'Richiesto'} il {fmt(req.requested_at)}
            </Typography>
          </Box>
          {editable ? <Button size="small" disabled={busy != null} onClick={() => void run('cancel-report-request', 'Richiesta annullata')}>Annulla la richiesta</Button> : null}
        </Box>
      ) : (
        <Box sx={{ display: 'grid', gap: 1 }}>
          <RecordEmpty>{d.has_trashed_report ? "Il rapportino firmato è nel Cestino." : "Nessun rapporto d'intervento."}</RecordEmpty>
          {editable ? (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
              {/* span: il Tooltip non scatta su un pulsante disabilitato */}
              <span>
                <Button size="small" variant="outlined" disabled={noFollower || busy != null} onClick={() => void run('request-report', 'Richiesta inviata')}>Richiedi rapporto d'intervento</Button>
              </span>
              {d.has_trashed_report ? <Button size="small" disabled={busy != null} onClick={() => void run('signed-report/restore', 'Rapportino ripristinato')}>Ripristina il rapportino</Button> : null}
            </Box>
          ) : null}
          {editable && noFollower ? <Typography sx={{ fontSize: 11.5, color: 'text.secondary' }}>Prima scegli chi segue il PO.</Typography> : null}
        </Box>
      )}
      <ConfirmActionDialog
        open={confirmTrash}
        busy={busy === 'signed-report/trash'}
        title="Spostare il rapportino nel Cestino?"
        description="Il rapportino firmato resta conservato e si potrà ripristinare dal Cestino finché il PO non ne ha un altro."
        confirmText="Sposta nel Cestino"
        confirmColor="error"
        onClose={() => setConfirmTrash(false)}
        onConfirm={() => void run('signed-report/trash', 'Rapportino spostato nel Cestino')}
      />
    </RecordSection>
  )
}
