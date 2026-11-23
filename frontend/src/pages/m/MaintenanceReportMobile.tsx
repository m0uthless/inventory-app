import * as React from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { Alert, Box, Button, CircularProgress, IconButton, LinearProgress, Typography } from '@mui/material'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'

import { api } from '@shared/api/client'
import { apiErrorToMessage, getApiErrorFieldErrors } from '@shared/api/error'
import { fetchAll } from '../../api/fetchAll'
import SignaturePad from '../../features/maintenance/mobile/SignaturePad'
import {
  clearDraft, COMPANY_LABEL, draftErrors, draftKey, lastChoices, loadDraft, newDraft, rememberChoices, saveDraft, toPayload,
  type Company, type ReportDraft,
} from '../../features/maintenance/mobile/reportDraft'
import StepPick from '../../features/maintenance/mobile/steps/StepPick'
import StepCompany from '../../features/maintenance/mobile/steps/StepCompany'
import StepIntervention from '../../features/maintenance/mobile/steps/StepIntervention'
import StepWork from '../../features/maintenance/mobile/steps/StepWork'
import StepPlace from '../../features/maintenance/mobile/steps/StepPlace'
import StepSummary, { type EditableStep, type Signatures } from '../../features/maintenance/mobile/steps/StepSummary'
import { rowName } from '../../features/maintenance/mtModel'
import type { MtTarget, TodoRow } from '../maintenanceTypes'

type Step = EditableStep | 'summary' | 'done'
type Tech = { id: number; full_name: string }
type Saved = { id: number; already?: boolean; report?: { company: Company; company_label?: string; number: number } | null }
type SendError = { kind: 'network' } | { kind: 'fields'; lines: string[] } | { kind: 'other'; message: string }

const ORDER: Step[] = ['company', 'intervention', 'work', 'place', 'summary']
/** Campi della bozza controllati prima di lasciare ciascun passo. */
const STEP_FIELDS: Partial<Record<Step, (keyof ReportDraft)[]>> = {
  company: ['company'],
  intervention: ['request_text', 'tech', 'performed_at'],
  work: ['work_done'],
  place: ['place_other', 'km'],
}
/** Nomi dei campi del server, per gli errori di validazione sul riepilogo. */
const FIELD_LABEL: Record<string, string> = {
  plan: 'Piano', inventory: 'Inventario', device: 'Device', performed_at: "Data dell'intervento", result: 'Esito', tech: 'Tecnico',
  company: 'Intestazione', intervention_type: 'Tipo di intervento', request_text: 'Richiesta', request_date: 'Data richiesta',
  work_done: 'Lavoro eseguito', instruments: 'Strumenti', spare_parts: 'Ricambi', place: 'Luogo', place_other: 'Luogo',
  start_time: 'Inizio lavoro', end_time: 'Fine lavoro', hours_text: 'Ore', km: 'Km', customer_signer_name: 'Nome di chi firma',
  tech_signature: 'Firma del tecnico', customer_signature: 'Firma del cliente', client_uuid: 'Rapportino',
}

function firstIncompleteStep(d: ReportDraft): Step | undefined {
  const errors = draftErrors(d)
  return ORDER.find((s) => (STEP_FIELDS[s] ?? []).some((f) => errors[f]))
}
const isIncomplete = (d: ReportDraft) => firstIncompleteStep(d) !== undefined

function sendErrorOf(e: unknown): SendError {
  const status = (e as { response?: { status?: number } })?.response?.status
  if (!status) return { kind: 'network' }
  if (status === 400) {
    const fields = Object.entries(getApiErrorFieldErrors(e)).filter(([k]) => k !== '_error')
    if (fields.length) {
      return { kind: 'fields', lines: fields.map(([k, v]) => (k === 'non_field_errors' ? v : `${FIELD_LABEL[k.split('.')[0]] ?? k}: ${v}`)) }
    }
  }
  return { kind: 'other', message: apiErrorToMessage(e) }
}

/**
 * Rapportino firmato dal telefono (spec 2026-11-23), fuori dal layout dell'app:
 * scelta della scadenza → intestazione → intervento → lavoro → dove e quanto →
 * riepilogo con le due firme → invio. La bozza resta nel telefono finché non si invia.
 */
export default function MaintenanceReportMobile() {
  const { planId, target, targetId } = useParams<{ planId?: string; target?: string; targetId?: string }>()
  // Le due rotte rendono lo stesso albero: la chiave riparte da zero a ogni scadenza.
  return <ReportFlow key={`${planId}.${target}.${targetId}`} planId={planId} target={target} targetId={targetId} />
}

function ReportFlow({ planId, target, targetId }: { planId?: string; target?: string; targetId?: string }) {
  const nav = useNavigate()
  const loc = useLocation()
  const picked = (loc.state as { row?: TodoRow } | null)?.row
  const tgt: MtTarget | null = target === 'inventory' || target === 'device' ? target : null
  const key = planId && tgt && targetId ? draftKey(planId, tgt, targetId) : null

  const [row, setRow] = React.useState<TodoRow | null>(null)
  const [loadError, setLoadError] = React.useState<string | null>(null)
  const [techs, setTechs] = React.useState<Tech[]>([])
  const [draft, setDraft] = React.useState<ReportDraft | null>(null)
  const [step, setStep] = React.useState<Step>('company')
  const [shown, setShown] = React.useState(false)
  const [sigs, setSigs] = React.useState<Signatures>({})
  const [pad, setPad] = React.useState<'tech' | 'customer' | null>(null)
  const [sending, setSending] = React.useState(false)
  const [sendError, setSendError] = React.useState<SendError | null>(null)
  const [saved, setSaved] = React.useState<Saved | null>(null)

  // La scadenza dell'URL: dall'elenco arriva già nello state, da link/QR si cerca.
  React.useEffect(() => {
    if (!key || !tgt) return
    const matches = (r: TodoRow) => r.plan_id === Number(planId) && (tgt === 'device' ? r.device_id : r.inventory_id) === Number(targetId)
    if (picked && picked.target === tgt && matches(picked)) { setRow(picked); return }
    let alive = true
    fetchAll<TodoRow>('/maintenance-plans/todo/', { plan: planId, target: tgt })
      .then((rows) => {
        if (!alive) return
        const r = rows.find(matches)
        if (r) setRow(r)
        else setLoadError('Scadenza non trovata: forse è già stata registrata o non è visibile per te.')
      })
      .catch((e) => { if (alive) setLoadError(apiErrorToMessage(e)) })
    return () => { alive = false }
  }, [key, tgt, planId, targetId, picked])

  React.useEffect(() => {
    if (!key) return
    fetchAll<Tech>('/techs/', { ordering: 'last_name', is_active: 'true' }).then(setTechs).catch(() => setTechs([]))
  }, [key])

  // Bozza: quella salvata per questa scadenza, altrimenti una nuova (salvata subito: il client_uuid resta lo stesso).
  React.useEffect(() => {
    if (!row || !key) return
    const last = lastChoices()
    // Sopra i predefiniti: una bozza di una versione precedente potrebbe non avere tutti i campi.
    // Una bozza di un'altra scadenza (il piano è andato avanti) non si riusa: rimandarla duplicherebbe un rapportino vecchio.
    const found = loadDraft(key)
    const stored = found && found.due_date === (row.next_due_date ?? '') ? found : null
    const d = { ...newDraft(row, last.company, last.tech), ...stored }
    saveDraft(key, d)
    setDraft(d)
    // Bozza ripresa (es. dopo un nuovo login) già completa: si riparte dalle firme.
    if (stored && !isIncomplete(d)) setStep('summary')
  }, [row, key])

  const update = React.useCallback((patch: Partial<ReportDraft>) => {
    setDraft((cur) => (cur ? { ...cur, ...patch } : cur))
  }, [])
  React.useEffect(() => { if (draft && key && !saved) saveDraft(key, draft) }, [draft, key, saved])

  // Un solo tecnico attivo: si propone lui. Un tecnico ricordato ma non più attivo si toglie.
  React.useEffect(() => {
    if (!draft || !techs.length) return
    const known = draft.tech != null && techs.some((t) => t.id === draft.tech)
    if (!known) {
      const tech = techs.length === 1 ? techs[0].id : null
      if (tech !== draft.tech) update({ tech })
    }
  }, [draft, techs, update])

  if (!key) {
    return (
      <Shell title="Rapportino" onBack={() => nav('/maintenance')} backLabel="Torna ad Archie">
        <StepPick onPick={(r) => nav(`/m/rapportino/${r.plan_id}/${r.target}/${r.target === 'device' ? r.device_id : r.inventory_id}`, { state: { row: r } })} />
      </Shell>
    )
  }
  if (loadError) {
    return (
      <Shell title="Rapportino" onBack={() => nav('/m/rapportino')} backLabel="Torna all'elenco">
        <Alert severity="warning" sx={{ mb: 2 }}>{loadError}</Alert>
        <Button fullWidth variant="contained" onClick={() => nav('/m/rapportino')} sx={{ minHeight: 48 }}>Scegli un'altra scadenza</Button>
      </Shell>
    )
  }
  if (!row || !draft) {
    return <Shell title="Rapportino"><Box sx={{ display: 'grid', placeItems: 'center', py: 6 }}><CircularProgress /></Box></Shell>
  }

  const errors = draftErrors(draft)
  const visible = shown ? errors : {}
  const index = ORDER.indexOf(step)
  const go = (s: Step) => {
    // Tornare a un passo dei dati vuol dire poter cambiare ciò che è stato firmato: le firme si rifanno.
    if (s !== 'summary' && s !== 'done') setSigs({})
    setShown(false); setStep(s); window.scrollTo?.(0, 0)
  }
  const next = () => {
    if ((STEP_FIELDS[step] ?? []).some((f) => errors[f])) { setShown(true); return }
    go(ORDER[index + 1])
  }
  const back = () => (index > 0 ? go(ORDER[index - 1]) : nav('/m/rapportino'))
  const techName = techs.find((t) => t.id === draft.tech)?.full_name ?? ''
  const readyToSend = Boolean(sigs.tech && sigs.customer && draft.customer_signer_name.trim())

  const send = async () => {
    // Le regole dei passi valgono anche qui: una bozza ricaricata potrebbe essere incompleta.
    const missing = firstIncompleteStep(draft)
    if (missing) { setShown(true); setStep(missing); return }
    if (!sigs.tech || !sigs.customer) return
    setSending(true); setSendError(null)
    try {
      const { data, status } = await api.post<Saved>('/maintenance-events/signed-report/', toPayload(draft, sigs.tech, sigs.customer))
      clearDraft(key)
      rememberChoices(draft.company, draft.tech)
      // 200 = il server aveva già questo client_uuid (invio ripetuto): non è un nuovo salvataggio.
      setSaved({ ...data, already: status === 200 })
      setStep('done')
    } catch (e) {
      setSendError(sendErrorOf(e))
    } finally {
      setSending(false)
    }
  }

  if (step === 'done' && saved) {
    const label = saved.report?.company_label ?? (saved.report ? COMPANY_LABEL[saved.report.company] : '')
    return (
      <Shell title="Rapportino">
        <Box sx={{ display: 'grid', gap: 2, pt: 2 }}>
          <Alert severity="success" icon={false} sx={{ fontSize: 15 }}>
            <Typography component="h2" sx={{ fontSize: 20, fontWeight: 650 }}>{saved.already ? `Questo rapportino era già stato salvato: n. ${saved.report?.number ?? '—'}` : `Rapportino n. ${saved.report?.number ?? '—'} salvato`}</Typography>
            <Typography sx={{ fontSize: 13.5, mt: 0.5 }}>{[label, row.customer_name, rowName(row)].filter(Boolean).join(' · ')}</Typography>
          </Alert>
          <Button variant="contained" component="a" href={`/api/maintenance-events/${saved.id}/pdf/`} target="_blank" rel="noopener" sx={{ minHeight: 52, fontSize: 16 }}>
            Apri il PDF
          </Button>
          <Button variant="outlined" onClick={() => nav('/m/rapportino')} sx={{ minHeight: 52, fontSize: 16 }}>Nuovo rapportino</Button>
        </Box>
      </Shell>
    )
  }

  const subtitle = `${rowName(row)} · ${row.customer_name}`
  const footer = step === 'company' ? null : step === 'summary' ? (
    <>
      <Button variant="outlined" onClick={back} disabled={sending} sx={{ minHeight: 52, flex: '0 0 auto' }}>Indietro</Button>
      <Button variant="contained" onClick={() => void send()} disabled={sending || !readyToSend} sx={{ minHeight: 52, flex: 1, fontSize: 16 }}>
        {sending ? 'Invio…' : sendError && sendError.kind !== 'fields' ? 'Riprova' : 'Invia il rapportino'}
      </Button>
    </>
  ) : (
    <>
      <Button variant="outlined" onClick={back} sx={{ minHeight: 52, flex: 1 }}>Indietro</Button>
      <Button variant="contained" onClick={next} sx={{ minHeight: 52, flex: 1, fontSize: 16 }}>Avanti</Button>
    </>
  )

  return (
    <Shell title="Rapportino" subtitle={subtitle} progress={(index + 1) / ORDER.length} onBack={back}
      backLabel={index > 0 ? 'Passo precedente' : "Torna all'elenco"} footer={footer}>
      {step === 'company' ? (
        <StepCompany value={draft.company} onPick={(c) => { update({ company: c }); rememberChoices(c, null); go('intervention') }} />
      ) : step === 'intervention' ? (
        <StepIntervention d={draft} set={(p) => { update(p); if (p.tech) rememberChoices(null, p.tech) }} errors={visible} techs={techs} />
      ) : step === 'work' ? (
        <StepWork d={draft} set={update} errors={visible} />
      ) : step === 'place' ? (
        <StepPlace d={draft} set={update} errors={visible} />
      ) : (
        <>
          <StepSummary d={draft} row={row} techName={techName} sigs={sigs} onSign={setPad} onEdit={go}
            onSignerName={(v) => { update({ customer_signer_name: v }); setSigs({}) }} />
          {sendError ? (
            <Alert severity={sendError.kind === 'fields' ? 'error' : 'warning'} sx={{ mt: 2 }} role="alert">
              {sendError.kind === 'network' ? 'Connessione assente: il rapportino non è stato inviato. Le firme restano, premi «Riprova».'
                : sendError.kind === 'other' ? sendError.message
                  : (
                    <>
                      Il server non ha accettato il rapportino:
                      <Box component="ul" sx={{ m: '4px 0 0', pl: 2.5 }}>{sendError.lines.map((l) => <li key={l}>{l}</li>)}</Box>
                    </>
                  )}
            </Alert>
          ) : !readyToSend ? (
            <Typography sx={{ mt: 2, fontSize: 12.5, color: 'text.secondary' }}>Per inviare servono le due firme e il nome di chi firma per il cliente.</Typography>
          ) : null}
        </>
      )}
      {pad ? (
        <SignaturePad
          title={pad === 'tech' ? 'Firma del tecnico' : 'Firma del cliente'}
          subtitle={pad === 'tech' ? techName : draft.customer_signer_name || row.customer_name}
          onCancel={() => setPad(null)}
          onConfirm={(png) => { setSigs((s) => ({ ...s, [pad]: png })); setPad(null) }}
        />
      ) : null}
    </Shell>
  )
}

/** Cornice della pagina: barra in alto, una colonna stretta, pulsanti in basso sempre a portata di pollice. */
function Shell({ title, subtitle, progress, onBack, backLabel, footer, children }: {
  title: string
  subtitle?: string
  progress?: number
  onBack?: () => void
  backLabel?: string
  footer?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <Box sx={{ minHeight: '100dvh', bgcolor: 'background.default', color: 'text.primary', display: 'flex', flexDirection: 'column' }}>
      <Box component="header" sx={{ position: 'sticky', top: 0, zIndex: 2, bgcolor: 'background.paper', borderBottom: '1px solid', borderColor: 'divider' }}>
        <Box sx={{ maxWidth: 560, mx: 'auto', display: 'flex', alignItems: 'center', gap: 0.5, px: 0.5, minHeight: 56 }}>
          {onBack ? <IconButton aria-label={backLabel ?? 'Indietro'} onClick={onBack} sx={{ width: 48, height: 48 }}><ArrowBackIcon /></IconButton> : <Box sx={{ width: 12 }} />}
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography component="h1" sx={{ fontSize: 16, fontWeight: 650, lineHeight: 1.2 }}>{title}</Typography>
            {subtitle ? <Typography sx={{ fontSize: 12.5, color: 'text.secondary' }} noWrap>{subtitle}</Typography> : null}
          </Box>
        </Box>
        {progress != null ? <LinearProgress variant="determinate" value={progress * 100} aria-label="Avanzamento" sx={{ height: 3 }} /> : null}
      </Box>
      <Box component="main" sx={{ flex: 1, width: '100%', maxWidth: 560, mx: 'auto', px: 2, pt: 2.5, pb: 3 }}>{children}</Box>
      {footer ? (
        <Box sx={{ position: 'sticky', bottom: 0, zIndex: 2, bgcolor: 'background.paper', borderTop: '1px solid', borderColor: 'divider', pb: 'env(safe-area-inset-bottom)' }}>
          <Box sx={{ maxWidth: 560, mx: 'auto', display: 'flex', gap: 1, p: '10px 16px' }}>{footer}</Box>
        </Box>
      ) : null}
    </Box>
  )
}
