import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { Alert, Box, Button, CircularProgress, Typography } from '@mui/material'

import { api } from '@shared/api/client'
import { useAuth } from '../../auth/AuthProvider'
import SignaturePad from '../../features/maintenance/mobile/SignaturePad'
import {
  clearDraft, COMPANY_LABEL, lastChoices, loadDraft, newPoDraft, poDraftErrors, poDraftKey, rememberChoices, saveDraft, toPoPayload,
  type Company, type PoReportDraft, type PoRequest,
} from '../../features/maintenance/mobile/reportDraft'
import StepCompany from '../../features/maintenance/mobile/steps/StepCompany'
import StepIntervention from '../../features/maintenance/mobile/steps/StepIntervention'
import StepWork from '../../features/maintenance/mobile/steps/StepWork'
import StepPlace from '../../features/maintenance/mobile/steps/StepPlace'
import StepSummary, { type EditableStep, type Signatures } from '../../features/maintenance/mobile/steps/StepSummary'
import { sendErrorOf, type SendError } from './mobileErrors'
import { Shell } from './mobileShell'

type Step = EditableStep | 'summary' | 'done'
type Saved = { id: number; company: Company; company_label?: string; number: number; pdf_url: string; already?: boolean }

const ORDER: Step[] = ['company', 'intervention', 'work', 'place', 'summary']
const STEP_FIELDS: Partial<Record<Step, (keyof PoReportDraft)[]>> = {
  company: ['company'],
  intervention: ['request_text', 'device_text', 'performed_at'],
  work: ['work_done'],
  place: ['place_other', 'km'],
}

const firstIncompleteStep = (d: PoReportDraft): Step | undefined => {
  const errors = poDraftErrors(d)
  return ORDER.find((s) => (STEP_FIELDS[s] ?? []).some((f) => errors[f]))
}

/**
 * Rapportino firmato dal telefono su una richiesta di PO (spec 2026-11-24, §6): stessi passi della manutenzione,
 * ma senza esito né tecnico (il nome stampato è quello di chi firma) e con «Apparecchio» obbligatorio.
 * Basta essere l'assegnatario della richiesta: nessun permesso di manutenzione o PO.
 */
export default function PoReportFlow({ requestId }: { requestId: string }) {
  const nav = useNavigate()
  const { me } = useAuth()
  const key = poDraftKey(requestId)

  const [req, setReq] = React.useState<PoRequest | null>(null)
  const [gone, setGone] = React.useState<string | null>(null)
  const [draft, setDraft] = React.useState<PoReportDraft | null>(null)
  const [step, setStep] = React.useState<Step>('company')
  const [shown, setShown] = React.useState(false)
  const [sigs, setSigs] = React.useState<Signatures>({})
  const [pad, setPad] = React.useState<'tech' | 'customer' | null>(null)
  const [sending, setSending] = React.useState(false)
  const [sendError, setSendError] = React.useState<SendError | null>(null)
  const [saved, setSaved] = React.useState<Saved | null>(null)

  React.useEffect(() => {
    let alive = true
    api.get<PoRequest>(`/po-report-requests/${requestId}/`)
      .then(({ data }) => { if (alive) setReq(data) })
      .catch((e) => {
        if (!alive) return
        const status = (e as { response?: { status?: number } })?.response?.status
        setGone(status === 404 ? 'Questa richiesta non è più tua o è già stata chiusa.' : 'Non riesco a caricare la richiesta. Controlla la connessione e riprova.')
      })
    return () => { alive = false }
  }, [requestId])

  React.useEffect(() => {
    if (!req) return
    const stored = loadDraft(key) as PoReportDraft | null
    const d = { ...newPoDraft(req, lastChoices().company), ...stored }
    saveDraft(key, d)
    setDraft(d)
    if (stored && !firstIncompleteStep(d)) setStep('summary')
  }, [req, key])

  const update = React.useCallback((patch: Partial<PoReportDraft>) => {
    setDraft((cur) => (cur ? { ...cur, ...patch } : cur))
  }, [])
  React.useEffect(() => { if (draft && !saved) saveDraft(key, draft) }, [draft, key, saved])

  if (gone) {
    return (
      <Shell title="Rapportino" onBack={() => nav('/m/rapportino')} backLabel="Torna alle richieste">
        <Alert severity="warning" sx={{ mb: 2 }}>{gone}</Alert>
        <Button fullWidth variant="contained" onClick={() => nav('/m/rapportino')} sx={{ minHeight: 48 }}>Torna alle richieste</Button>
      </Shell>
    )
  }
  if (!req || !draft) {
    return <Shell title="Rapportino"><Box sx={{ display: 'grid', placeItems: 'center', py: 6 }}><CircularProgress /></Box></Shell>
  }

  const errors = poDraftErrors(draft)
  const visible = shown ? errors : {}
  const index = ORDER.indexOf(step)
  const techName = me ? [me.first_name, me.last_name].filter(Boolean).join(' ') || me.username : ''
  const readyToSend = Boolean(sigs.tech && sigs.customer && draft.customer_signer_name.trim())
  const go = (s: Step) => {
    if (s !== 'summary' && s !== 'done') setSigs({})
    setShown(false); setStep(s); window.scrollTo?.(0, 0)
  }
  const next = () => {
    if ((STEP_FIELDS[step] ?? []).some((f) => errors[f])) { setShown(true); return }
    go(ORDER[index + 1])
  }
  const back = () => (index > 0 ? go(ORDER[index - 1]) : nav('/m/rapportino'))

  const send = async () => {
    const missing = firstIncompleteStep(draft)
    if (missing) { setShown(true); setStep(missing); return }
    if (!sigs.tech || !sigs.customer) return
    setSending(true); setSendError(null)
    try {
      const { data, status } = await api.post<Saved>(`/po-report-requests/${requestId}/signed-report/`, toPoPayload(draft, sigs.tech, sigs.customer))
      clearDraft(key)
      rememberChoices(draft.company, null)
      setSaved({ ...data, already: status === 200 })
      setStep('done')
    } catch (e) {
      const st = (e as { response?: { status?: number } })?.response?.status
      if (st === 404) { setGone('Questa richiesta non è più tua o è già stata chiusa.'); return }
      setSendError(sendErrorOf(e))
    } finally {
      setSending(false)
    }
  }

  if (step === 'done' && saved) {
    const label = saved.company_label ?? COMPANY_LABEL[saved.company]
    return (
      <Shell title="Rapportino">
        <Box sx={{ display: 'grid', gap: 2, pt: 2 }}>
          <Alert severity="success" icon={false} sx={{ fontSize: 15 }}>
            <Typography component="h2" sx={{ fontSize: 20, fontWeight: 650 }}>{saved.already ? `Questo rapportino era già stato salvato: n. ${saved.number}` : `Rapportino n. ${saved.number} salvato`}</Typography>
            <Typography sx={{ fontSize: 13.5, mt: 0.5 }}>{[label, req.customer_name, `PO ${req.po_number}`].filter(Boolean).join(' · ')}</Typography>
          </Alert>
          <Button variant="contained" component="a" href={saved.pdf_url} target="_blank" rel="noopener" sx={{ minHeight: 52, fontSize: 16 }}>Apri il PDF</Button>
          <Button variant="outlined" onClick={() => nav('/m/rapportino')} sx={{ minHeight: 52, fontSize: 16 }}>Altre richieste</Button>
        </Box>
      </Shell>
    )
  }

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
    <Shell title="Rapportino" subtitle={`PO ${req.po_number} · ${req.customer_name}`} progress={(index + 1) / ORDER.length} onBack={back}
      backLabel={index > 0 ? 'Passo precedente' : 'Torna alle richieste'} footer={footer}>
      {step === 'company' ? (
        <StepCompany value={draft.company} onPick={(c) => { update({ company: c }); rememberChoices(c, null); go('intervention') }} />
      ) : step === 'intervention' ? (
        <StepIntervention d={draft} set={update} errors={visible} po={{ assets: req.assets ?? [], deviceError: visible.device_text }} />
      ) : step === 'work' ? (
        <StepWork d={draft} set={update} errors={visible} />
      ) : step === 'place' ? (
        <StepPlace d={draft} set={update} errors={visible} />
      ) : (
        <>
          <StepSummary d={draft} po={req} techName={techName} sigs={sigs} onSign={setPad} onEdit={go}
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
          subtitle={pad === 'tech' ? techName : draft.customer_signer_name || req.customer_name}
          onCancel={() => setPad(null)}
          onConfirm={(png) => { setSigs((s) => ({ ...s, [pad]: png })); setPad(null) }}
        />
      ) : null}
    </Shell>
  )
}
