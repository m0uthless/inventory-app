import * as React from 'react'
import { Box, Button, Typography } from '@mui/material'

import type { TodoRow } from '../../../../pages/maintenanceTypes'
import { dShort } from '../../../contracts/contractModel'
import { rowName, rowSub } from '../../mtModel'
import { COMPANY_LABEL, INTERVENTION_LABEL, PLACE_LABEL, type PoRequest, type ReportDraft } from '../reportDraft'
import { Field, StepTitle } from './parts'

export type EditableStep = 'company' | 'intervention' | 'work' | 'place'
export type Signatures = { tech?: string; customer?: string }

const RESULT_LABEL = { ok: 'OK', partial: 'Parziale', ko: 'KO' } as const

function Section({ title, onEdit, children }: { title: string; onEdit?: () => void; children: React.ReactNode }) {
  return (
    <Box component="section" sx={{ borderTop: '1px solid', borderColor: 'divider', pt: 1 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', minHeight: 48 }}>
        <Typography component="h3" sx={{ flex: 1, fontSize: 12, fontWeight: 650, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'text.secondary' }}>{title}</Typography>
        {onEdit ? <Button size="small" onClick={onEdit} aria-label={`Modifica: ${title}`} sx={{ minHeight: 48 }}>Modifica</Button> : null}
      </Box>
      <Box sx={{ display: 'grid', gap: 0.5, fontSize: 14, '& p': { m: 0 } }}>{children}</Box>
    </Box>
  )
}

function Line({ k, v }: { k: string; v: React.ReactNode }) {
  return <Box component="p"><Box component="span" sx={{ color: 'text.secondary' }}>{k}: </Box>{v || '—'}</Box>
}

function SignatureBox({ label, image, onSign, disabled }: { label: string; image?: string; onSign: () => void; disabled?: boolean }) {
  return image ? (
    <Box sx={{ display: 'grid', gap: 0.75 }}>
      <Box sx={{ bgcolor: '#fff', border: '1px solid', borderColor: 'divider', borderRadius: '8px', height: 96, display: 'grid', placeItems: 'center', overflow: 'hidden' }}>
        <Box component="img" src={image} alt={label} sx={{ width: '100%', height: '100%', objectFit: 'contain' }} />
      </Box>
      <Button variant="text" onClick={onSign} sx={{ minHeight: 48 }}>Rifai: {label.toLowerCase()}</Button>
    </Box>
  ) : (
    <Button variant="outlined" onClick={onSign} disabled={disabled} sx={{ minHeight: 56, fontSize: 15 }}>{label}</Button>
  )
}

/** Passo 6 · Riepilogo: anteprima a testo di ciò che si firma, poi le due firme e il nome di chi firma. */
export default function StepSummary({ d, row, extraRows = [], po, techName, sigs, onSign, onSignerName, onEdit, nameError }: {
  d: ReportDraft & { device_text?: string }
  row?: TodoRow
  /** Altri sistemi dello stesso rapportino. */
  extraRows?: TodoRow[]
  /** Rapportino di un PO: cliente e apparecchio dalla richiesta, niente esito né tecnico. */
  po?: PoRequest
  techName?: string
  sigs: Signatures
  onSign: (who: 'tech' | 'customer') => void
  onSignerName: (v: string) => void
  onEdit: (s: EditableStep) => void
  nameError?: string
}) {
  const biotron = d.company === 'biotron'
  const manySites = row ? new Set([row, ...extraRows].map((r) => r.site_id ?? null)).size > 1 : false
  const times = d.start_time || d.end_time ? `${d.start_time || '—'} – ${d.end_time || '—'}` : ''
  return (
    <Box sx={{ display: 'grid', gap: 1.5 }}>
      <StepTitle hint="Controlla: dopo le firme il rapportino non si modifica più.">Riepilogo</StepTitle>
      <Section title="Intestazione" onEdit={() => onEdit('company')}><p>{d.company ? COMPANY_LABEL[d.company] : '—'}</p></Section>
      <Section title={extraRows.length ? `Cliente e apparecchi · ${extraRows.length + 1}` : 'Cliente e apparecchio'}>
        {po ? (
          <>
            <p><b>{po.customer_name}</b>{po.customer_address ? ` · ${po.customer_address}` : ''}</p>
            <p>{d.device_text}</p>
            <p>PO {po.po_number}</p>
          </>
        ) : row ? (
          <>
            {/* Siti diversi: il sito va accanto a ogni sistema. */}
            <p><b>{row.customer_name}</b>{row.site_name && !manySites ? ` · ${row.site_name}` : ''}</p>
            {[row, ...extraRows].map((r) => <p key={`${r.plan_id}.${r.target}.${r.device_id ?? r.inventory_id}`}>{[rowName(r), rowSub(r), manySites ? r.site_name : ''].filter(Boolean).join(' · ')}</p>)}
          </>
        ) : null}
      </Section>
      <Section title="Intervento" onEdit={() => onEdit('intervention')}>
        <Line k="Tipo" v={INTERVENTION_LABEL[d.intervention_type]} />
        <Line k="Richiesta" v={<Box component="span" sx={{ whiteSpace: 'pre-wrap' }}>{d.request_text}</Box>} />
        <Line k="Data richiesta" v={d.request_date ? dShort(d.request_date) : ''} />
        {po ? null : <Line k="Esito" v={RESULT_LABEL[d.result]} />}
        {po ? null : <Line k="Tecnico" v={techName} />}
        <Line k="Data" v={dShort(d.performed_at)} />
      </Section>
      <Section title="Lavoro" onEdit={() => onEdit('work')}>
        <Box component="p" sx={{ whiteSpace: 'pre-wrap' }}>{d.work_done}</Box>
        {biotron ? (
          <Line k="Strumenti" v={d.instruments.filter((r) => r.type || r.model || r.serial)
            .map((r) => [r.type, r.model, r.serial && `S/N ${r.serial}`].filter(Boolean).join(' · ')).join('; ')} />
        ) : null}
        <Line k="Ricambi" v={d.spare_parts.filter((s) => s.trim()).join('; ')} />
      </Section>
      <Section title="Dove e quanto" onEdit={() => onEdit('place')}>
        <Line k="Luogo" v={d.place === 'other' ? `${PLACE_LABEL.other}: ${d.place_other}` : PLACE_LABEL[d.place]} />
        <Line k="Orario" v={times} />
        <Line k="Ore" v={d.hours_text} />
        <Line k="Km" v={d.km != null ? String(d.km) : ''} />
      </Section>
      <Section title="Firme">
        <Box sx={{ display: 'grid', gap: 1.5, mt: 0.5 }}>
          <Field id="mr-signer" label="Nome e cognome di chi firma per il cliente" value={d.customer_signer_name} error={nameError}
            helperText={sigs.tech || sigs.customer ? 'Cambiarlo annulla le firme già fatte.' : undefined}
            onChange={(e) => onSignerName(e.target.value)} slotProps={{ htmlInput: { maxLength: 255, autoComplete: 'off' } }} />
          <SignatureBox label="Firma del tecnico" image={sigs.tech} onSign={() => onSign('tech')} />
          <SignatureBox label="Firma del cliente" image={sigs.customer} onSign={() => onSign('customer')} disabled={!sigs.tech} />
          <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>Se torni a modificare i dati, le firme si rifanno.</Typography>
        </Box>
      </Section>
    </Box>
  )
}
