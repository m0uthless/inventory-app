import { Autocomplete, Box, MenuItem, TextField } from '@mui/material'

import { todayIso } from '../../mtModel'
import { INTERVENTION_LABEL, type InterventionType, type PoReportDraft, type ReportResult } from '../reportDraft'
import { BigChoice, Field, Label, StepTitle, type StepProps } from './parts'

const RESULTS: { value: ReportResult; label: string; tone: 'success' | 'warning' | 'error' }[] = [
  { value: 'ok', label: 'OK', tone: 'success' },
  { value: 'partial', label: 'Parziale', tone: 'warning' },
  { value: 'ko', label: 'KO', tone: 'error' },
]

/** Variante del PO: niente esito né tecnico; «Apparecchio» obbligatorio, scelto dall'elenco o scritto a mano. */
export type PoVariant = { assets: { label: string }[]; deviceError?: string }

/** Passo 3 · Intervento: tipo, richiesta, data richiesta, esito, tecnico, data (nel PO: apparecchio, senza esito né tecnico). */
export default function StepIntervention({ d, set, errors, techs = [], po }: Omit<StepProps, 'set'> & {
  set: (patch: Partial<PoReportDraft>) => void
  techs?: { id: number; full_name: string }[]
  po?: PoVariant
}) {
  const device = (d as Partial<PoReportDraft>).device_text ?? ''
  return (
    <Box sx={{ display: 'grid', gap: 2.25 }}>
      <StepTitle>Intervento</StepTitle>
      <BigChoice label="Tipo di intervento" value={d.intervention_type} onChange={(v: InterventionType) => set({ intervention_type: v })}
        options={(Object.keys(INTERVENTION_LABEL) as InterventionType[]).map((k) => ({ value: k, label: INTERVENTION_LABEL[k] }))} />
      {po ? (
        <Box>
          <Label htmlFor="mr-device">Apparecchio</Label>
          <Autocomplete id="mr-device" freeSolo options={po.assets.map((a) => a.label)} inputValue={device}
            onInputChange={(_, v, reason) => { if (reason !== 'reset' || v) set({ device_text: v }) }}
            renderInput={(params) => (
              <TextField {...params} error={Boolean(po.deviceError)} helperText={po.deviceError ?? 'Scrivilo o scegli fra quelli del cliente.'}
                inputProps={{ ...params.inputProps, maxLength: 255 }}
                sx={{ '& .MuiInputBase-root': { minHeight: 48, fontSize: 16 } }} />
            )} />
        </Box>
      ) : null}
      <Field id="mr-request" label="Richiesta di intervento e motivazione" multiline minRows={2} value={d.request_text} error={errors.request_text}
        onChange={(e) => set({ request_text: e.target.value })} />
      <Field id="mr-request-date" label="Data richiesta o arrivo strumento" optional type="date" value={d.request_date}
        onChange={(e) => set({ request_date: e.target.value })} />
      {po ? null : (
        <>
          <BigChoice label="Esito" columns={3} value={d.result} onChange={(v) => set({ result: v })} options={RESULTS} />
          <Field id="mr-tech" label="Tecnico" select value={d.tech ?? ''} error={errors.tech}
            onChange={(e) => set({ tech: e.target.value === '' ? null : Number(e.target.value) })}
            slotProps={{ select: { displayEmpty: true } }}>
            <MenuItem value="">Scegli il tecnico…</MenuItem>
            {techs.map((t) => <MenuItem key={t.id} value={t.id} sx={{ minHeight: 48 }}>{t.full_name}</MenuItem>)}
          </Field>
        </>
      )}
      <Field id="mr-date" label="Data dell'intervento" type="date" value={d.performed_at} error={errors.performed_at}
        onChange={(e) => set({ performed_at: e.target.value })} slotProps={{ htmlInput: { max: todayIso() } }} />
    </Box>
  )
}
