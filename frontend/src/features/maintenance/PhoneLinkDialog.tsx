import * as React from 'react'
import QRCode from 'qrcode'
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography } from '@mui/material'
import { useToast } from '@shared/ui/toast'

/** «Compila sul telefono»: il link assoluto della pagina del rapportino per il telefono e il suo QR. */
export default function PhoneLinkDialog({ open, path, onClose }: { open: boolean; path: string; onClose: () => void }) {
  const toast = useToast()
  const url = `${window.location.origin}${path}`
  const [qr, setQr] = React.useState<string | null>(null)
  React.useEffect(() => {
    if (!open) return
    let alive = true
    QRCode.toDataURL(url, { margin: 1, width: 240 }).then((d) => { if (alive) setQr(d) }).catch(() => { if (alive) setQr(null) })
    return () => { alive = false }
  }, [open, url])
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); toast.success('Link copiato') } catch { toast.error('Copia non riuscita: seleziona il link a mano') }
  }
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs" aria-labelledby="phone-link-title">
      <DialogTitle id="phone-link-title">Compila sul telefono</DialogTitle>
      <DialogContent sx={{ display: 'grid', gap: 1.5, justifyItems: 'center' }}>
        <Typography sx={{ fontSize: 13, color: 'text.secondary', justifySelf: 'stretch' }}>Inquadra il codice con il telefono, o copia il link: il rapportino si compila e si fa firmare dal cliente.</Typography>
        <Box sx={{ width: 240, height: 240, bgcolor: '#fff', borderRadius: '8px', display: 'grid', placeItems: 'center' }}>
          {qr ? <Box component="img" src={qr} alt="Codice QR del link" sx={{ width: 240, height: 240 }} /> : null}
        </Box>
        <TextField value={url} fullWidth size="small" label="Link" slotProps={{ input: { readOnly: true } }} />
      </DialogContent>
      <DialogActions>
        <Button onClick={() => void copy()}>Copia link</Button>
        <Button onClick={onClose}>Chiudi</Button>
      </DialogActions>
    </Dialog>
  )
}
