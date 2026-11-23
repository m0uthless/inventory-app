import { Box } from '@mui/material'

import { computeHours, PLACE_LABEL, type Place } from '../reportDraft'
import { BigChoice, Field, StepTitle, type StepProps } from './parts'

/** Passo 5 · Dove e quanto: luogo, inizio/fine, ore calcolate (modificabili), km. */
export default function StepPlace({ d, set, errors }: StepProps) {
  // Cambiare un orario ricalcola le ore; il tecnico può poi correggerle a mano.
  const setTime = (patch: { start_time?: string; end_time?: string }) => {
    const next = { start_time: d.start_time, end_time: d.end_time, ...patch }
    set({ ...patch, hours_text: computeHours(next.start_time, next.end_time) || d.hours_text })
  }
  return (
    <Box sx={{ display: 'grid', gap: 2.25 }}>
      <StepTitle>Dove e quanto</StepTitle>
      <BigChoice label="Luogo" columns={2} value={d.place} onChange={(v: Place) => set({ place: v })}
        options={(Object.keys(PLACE_LABEL) as Place[]).map((k) => ({ value: k, label: PLACE_LABEL[k] }))} />
      {d.place === 'other' ? (
        <Field id="mr-place-other" label="Quale luogo" value={d.place_other} error={errors.place_other} onChange={(e) => set({ place_other: e.target.value })} />
      ) : null}
      <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25 }}>
        <Field id="mr-start" label="Inizio lavoro" optional type="time" value={d.start_time} onChange={(e) => setTime({ start_time: e.target.value })} />
        <Field id="mr-end" label="Fine lavoro" optional type="time" value={d.end_time} onChange={(e) => setTime({ end_time: e.target.value })} />
      </Box>
      <Field id="mr-hours" label="Ore di lavoro" optional value={d.hours_text} placeholder="es. 2 h 15"
        helperText={d.company === 'medical_imaging' ? 'Stampate sul rapportino Medical Imaging.' : undefined}
        onChange={(e) => set({ hours_text: e.target.value })} slotProps={{ htmlInput: { maxLength: 64 } }} />
      <Field id="mr-km" label="Km percorsi" optional type="number" value={d.km ?? ''} error={errors.km}
        onChange={(e) => set({ km: e.target.value === '' ? null : Number(e.target.value) })}
        slotProps={{ htmlInput: { min: 0, max: 100000, step: 1, inputMode: 'numeric' } }} />
    </Box>
  )
}
