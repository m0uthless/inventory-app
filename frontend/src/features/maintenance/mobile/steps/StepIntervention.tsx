import { Box, MenuItem } from '@mui/material'

import { todayIso } from '../../mtModel'
import { INTERVENTION_LABEL, type InterventionType, type ReportResult } from '../reportDraft'
import { BigChoice, Field, StepTitle, type StepProps } from './parts'

const RESULTS: { value: ReportResult; label: string; tone: 'success' | 'warning' | 'error' }[] = [
  { value: 'ok', label: 'OK', tone: 'success' },
  { value: 'partial', label: 'Parziale', tone: 'warning' },
  { value: 'ko', label: 'KO', tone: 'error' },
]

/** Passo 3 · Intervento: tipo, richiesta, data richiesta, esito, tecnico, data. */
export default function StepIntervention({ d, set, errors, techs }: StepProps & { techs: { id: number; full_name: string }[] }) {
  return (
    <Box sx={{ display: 'grid', gap: 2.25 }}>
      <StepTitle>Intervento</StepTitle>
      <BigChoice label="Tipo di intervento" value={d.intervention_type} onChange={(v: InterventionType) => set({ intervention_type: v })}
        options={(Object.keys(INTERVENTION_LABEL) as InterventionType[]).map((k) => ({ value: k, label: INTERVENTION_LABEL[k] }))} />
      <Field id="mr-request" label="Richiesta di intervento e motivazione" multiline minRows={2} value={d.request_text} error={errors.request_text}
        onChange={(e) => set({ request_text: e.target.value })} />
      <Field id="mr-request-date" label="Data richiesta o arrivo strumento" optional type="date" value={d.request_date}
        onChange={(e) => set({ request_date: e.target.value })} />
      <BigChoice label="Esito" columns={3} value={d.result} onChange={(v) => set({ result: v })} options={RESULTS} />
      <Field id="mr-tech" label="Tecnico" select value={d.tech ?? ''} error={errors.tech}
        onChange={(e) => set({ tech: e.target.value === '' ? null : Number(e.target.value) })}
        slotProps={{ select: { displayEmpty: true } }}>
        <MenuItem value="">Scegli il tecnico…</MenuItem>
        {techs.map((t) => <MenuItem key={t.id} value={t.id} sx={{ minHeight: 48 }}>{t.full_name}</MenuItem>)}
      </Field>
      <Field id="mr-date" label="Data dell'intervento" type="date" value={d.performed_at} error={errors.performed_at}
        onChange={(e) => set({ performed_at: e.target.value })} slotProps={{ htmlInput: { max: todayIso() } }} />
    </Box>
  )
}
