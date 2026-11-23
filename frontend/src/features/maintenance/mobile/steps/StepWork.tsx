import { Box, Button, IconButton, TextField, Typography } from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import CloseIcon from '@mui/icons-material/Close'

import type { InstrumentRow } from '../reportDraft'
import { Field, Label, StepTitle, type StepProps } from './parts'

const big = { '& .MuiInputBase-root': { minHeight: 48, fontSize: 16 } }
const EMPTY_INSTRUMENT: InstrumentRow = { type: '', model: '', serial: '' }

/** Passo 4 · Lavoro: lavoro eseguito, strumenti (solo Biotron), ricambi; righe aggiungibili. */
export default function StepWork({ d, set, errors }: StepProps) {
  const needNote = d.result !== 'ok'
  const setInstrument = (i: number, patch: Partial<InstrumentRow>) =>
    set({ instruments: d.instruments.map((r, j) => (j === i ? { ...r, ...patch } : r)) })
  const setPart = (i: number, v: string) => set({ spare_parts: d.spare_parts.map((s, j) => (j === i ? v : s)) })

  return (
    <Box sx={{ display: 'grid', gap: 2.25 }}>
      <StepTitle hint={needNote ? 'Esito KO o parziale: scrivi anche cosa resta da fare.' : undefined}>Lavoro</StepTitle>
      <Field id="mr-work" label="Lavoro eseguito" multiline minRows={5} value={d.work_done} error={errors.work_done}
        onChange={(e) => set({ work_done: e.target.value })} />

      {d.company === 'biotron' ? (
        <Box>
          <Label optional>Strumenti utilizzati</Label>
          <Box sx={{ display: 'grid', gap: 1.25 }}>
            {d.instruments.map((r, i) => (
              <Box key={i} sx={{ display: 'grid', gap: 1, p: 1.25, pr: 0.5, borderRadius: '10px', border: '1px solid', borderColor: 'divider', gridTemplateColumns: '1fr auto' }}>
                <Box sx={{ display: 'grid', gap: 1 }}>
                  <TextField fullWidth placeholder="Tipo" value={r.type} onChange={(e) => setInstrument(i, { type: e.target.value })} slotProps={{ htmlInput: { 'aria-label': `Strumento ${i + 1}: tipo` } }} sx={big} />
                  <TextField fullWidth placeholder="Modello" value={r.model} onChange={(e) => setInstrument(i, { model: e.target.value })} slotProps={{ htmlInput: { 'aria-label': `Strumento ${i + 1}: modello` } }} sx={big} />
                  <TextField fullWidth placeholder="S/N" value={r.serial} onChange={(e) => setInstrument(i, { serial: e.target.value })} slotProps={{ htmlInput: { 'aria-label': `Strumento ${i + 1}: S/N` } }} sx={big} />
                </Box>
                <IconButton aria-label={`Togli lo strumento ${i + 1}`} onClick={() => set({ instruments: d.instruments.filter((_, j) => j !== i) })} sx={{ width: 48, height: 48 }}><CloseIcon /></IconButton>
              </Box>
            ))}
            <Button variant="outlined" startIcon={<AddIcon />} onClick={() => set({ instruments: [...d.instruments, { ...EMPTY_INSTRUMENT }] })} sx={{ minHeight: 48 }}>
              Aggiungi strumento
            </Button>
          </Box>
        </Box>
      ) : null}

      <Box>
        <Label optional>Ricambi sostituiti</Label>
        <Box sx={{ display: 'grid', gap: 1 }}>
          {d.spare_parts.map((s, i) => (
            <Box key={i} sx={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 0.5, alignItems: 'center' }}>
              <TextField fullWidth value={s} onChange={(e) => setPart(i, e.target.value)} slotProps={{ htmlInput: { 'aria-label': `Ricambio ${i + 1}` } }} sx={big} />
              <IconButton aria-label={`Togli il ricambio ${i + 1}`} onClick={() => set({ spare_parts: d.spare_parts.filter((_, j) => j !== i) })} sx={{ width: 48, height: 48 }}><CloseIcon /></IconButton>
            </Box>
          ))}
          <Button variant="outlined" startIcon={<AddIcon />} onClick={() => set({ spare_parts: [...d.spare_parts, ''] })} sx={{ minHeight: 48 }}>
            Aggiungi ricambio
          </Button>
          {!d.spare_parts.length ? <Typography sx={{ fontSize: 12.5, color: 'text.secondary' }}>Nessun ricambio: lascia vuoto se non ne hai sostituiti.</Typography> : null}
        </Box>
      </Box>
    </Box>
  )
}
