import * as React from 'react'
import { Box, Button, InputBase, CircularProgress, IconButton, ListItemIcon, Menu, MenuItem, Tooltip, Typography } from '@mui/material'
import CheckIcon from '@mui/icons-material/Check'
import { useToast } from '@shared/ui/toast'
import {
  BandAction, BandChip, BandEditing, BandProp, BandStat, BandTitleInput, CampoIcon, RecordEmpty, RecordField, RecordModal, RecordNotes, RecordSection, TimeBar,
  bandButtonSx, bandSolidSx, recordMono as mono, useRecordDraft, FileTiles,
} from '../../ui/campo'
import { parseAmount } from '../contracts/contractModel'
import PoReportPanel from './PoReportPanel'
import {
  DOCUMENT_SLOT_LABEL, STATUS_LABEL, STATUS_ORDER, formatEuro, nextStatus, prevStatus,
  canEditPoArea, type DocumentSlot, type PurchaseOrderDetail, type PurchaseOrderKind,
} from './types'
import { fmtNumber } from '@shared/utils/number'

/*
 * Finestra del Purchase Order (DESIGN.md › Record window, anteprima design-previews/pod-base.html): le proprietà
 * stanno nella testata, niente card «Dettagli». Stato (un passo avanti o indietro), «Seguito da» e area si cambiano
 * al volo; tipo, importo e descrizione da «Modifica» (descrizione e importo solo in «Inserito», regola del server).
 * Al centro il flusso a quattro passi (in modifica data dell'offerta, numero PO e fattura diventano campi), l'importo
 * con costi e margine, i documenti per tipo e le note; a lato il tempo con la soglia del sollecito e l'attività.
 */

export type PoEvent = {
  id: number
  created_at: string
  action: string
  actor_username?: string | null
  changes?: Record<string, { from?: unknown; to?: unknown } | [unknown, unknown]> | null
}

const PO_FIELD: Record<string, string> = {
  status: 'lo stato', kind: 'il tipo', offer_date: "la data dell'offerta", purchase_order: 'il numero PO', invoice_number: 'il numero fattura',
  amount: "l'importo", days: 'le giornate', daily_rate: 'la tariffa', costs_incurred: 'i costi sostenuti', description: 'la descrizione',
  notes: 'le note', client_name: 'il committente', customer: 'il cliente collegato', amount_mode: "la modalità dell'importo", followed_by: 'chi lo segue', area: "l'area",
}
const poVal = (k: string, v: unknown) => {
  if (v == null || v === '') return '—'
  if (k === 'status') return STATUS_LABEL[String(v) as keyof typeof STATUS_LABEL] ?? String(v)
  if (['amount', 'daily_rate', 'costs_incurred'].includes(k)) return formatEuro(String(v))
  return String(v)
}
function describePoEvent(e: PoEvent): React.ReactNode {
  if (e.action === 'create') return 'ha creato il Purchase Order'
  if (e.action === 'delete') return 'lo ha spostato nel cestino'
  if (e.action === 'restore') return 'lo ha ripristinato'
  const ch = Object.entries(e.changes ?? {}).filter(([k]) => k !== 'updated_at')
  if (!ch.length) return 'ha modificato il Purchase Order'
  return ch.map(([k, v], i) => {
    const [from, to] = Array.isArray(v) ? v : [v?.from, v?.to]
    let txt: React.ReactNode
    if (k === 'document_added') txt = <>ha caricato <b>{String(to ?? '').replace(/^\w+: /, '')}</b></>
    else if (k === 'document_removed') txt = <>ha eliminato <b>{String(from ?? '').replace(/^\w+: /, '')}</b></>
    else if (/_document$/.test(k)) txt = <>ha caricato <b>{String(to ?? '')}</b></>
    else if (k === 'description' || k === 'notes' || k === 'followed_by' || k === 'area') txt = <>ha modificato {PO_FIELD[k]}</>
    else if (k === 'report_request') txt = String(to ?? '').startsWith('richiesto a ')
      ? <>ha chiesto il rapporto d'intervento a <b>{String(to).slice('richiesto a '.length)}</b></>
      : <>ha annullato la richiesta del rapporto d'intervento</>
    else if (k === 'signed_report') txt = to === 'nel Cestino'
      ? <>ha spostato nel Cestino il rapportino <b>{String(from ?? '')}</b></>
      : <>ha ripristinato il rapportino <b>{String(to ?? '')}</b></>
    else txt = <>ha cambiato {PO_FIELD[k] ?? k} da <b>{poVal(k, from)}</b> a <b>{poVal(k, to)}</b></>
    return <React.Fragment key={k}>{i ? '; ' : ''}{txt}</React.Fragment>
  })
}

export type PoPatch = Partial<{
  kind: PurchaseOrderKind; offer_date: string; purchase_order: string; invoice_number: string; costs_incurred: string | null
  description: string; amount: string; notes: string; followed_by: number | null; area: number | null
}>
export type PoUser = { id: number; label: string }

type Props = {
  detail: PurchaseOrderDetail | null
  loading: boolean
  committenteColor: string
  canChange: boolean
  canDelete: boolean
  /** Eventi di audit (null = permesso mancante). */
  events?: PoEvent[] | null
  /** Persone che possono seguire il PO. */
  users: PoUser[]
  meId?: number | null
  /** Aree fra cui scegliere, la tua area e se sei superuser (per la sola lettura dei PO di altre aree). */
  areas?: { id: number; label: string }[]
  myArea?: number | null
  isSuperuser?: boolean
  position?: string
  onPrev?: () => void
  onNext?: () => void
  onClose: () => void
  onEdit: () => void
  onDelete: () => void
  onRestore: () => void
  onCopy: (v: string) => void
  onPatch: (patch: PoPatch, label: string) => Promise<void> | void
  onAdvance: () => void
  onRevert: () => void
  onOpenCustomer?: () => void
  uploadingSlot: DocumentSlot | null
  deletingDocId: number | null
  onUploadDocument: (slot: DocumentSlot, file: File) => void
  onDeleteDocument: (docId: number) => void
  /** Dopo un'azione sul rapportino: la pagina ricarica il PO e l'elenco. */
  onReportChanged: () => void
}

const SLOTS: DocumentSlot[] = ['offer', 'po', 'invoice']
const NEXT_LABEL: Record<string, string> = { inviato: 'Segna come inviato', ricevuto: 'Registra PO ricevuto', fatturato: 'Registra fattura' }
// Soglie "da sollecitare" (decise per il restyle): giorni fermi nello stato corrente.
const SOLLECITO: Record<string, number> = { inserito: 7, inviato: 21, ricevuto: 14 }
const DAY = 864e5
const dIt = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '')
const num = (v?: string | null) => (v == null || v === '' ? null : Number(v))

type Draft = { description: string; kind: string; offer_date: string; purchase_order: string; invoice_number: string; amount: string; costs_incurred: string; notes: string; area: string }
const toDraft = (d: PurchaseOrderDetail): Draft => ({
  description: d.description ?? '', kind: d.kind, offer_date: d.offer_date ?? '', purchase_order: d.purchase_order ?? '', invoice_number: d.invoice_number ?? '',
  amount: d.amount ?? '', costs_incurred: d.costs_incurred ?? '', notes: d.notes ?? '', area: d.area != null ? String(d.area) : '',
})

export default function PurchaseOrderDetailCard(p: Props) {
  // La pagina monta la finestra solo con il PO già caricato (niente finestra di attesa).
  return p.detail ? <PoWindow {...p} detail={p.detail} /> : null
}

function PoWindow(p: Props & { detail: PurchaseOrderDetail }) {
  const d = p.detail
  const toast = useToast()
  const fileRefs = React.useRef<Partial<Record<DocumentSlot, HTMLInputElement | null>>>({})
  const [now] = React.useState(() => Date.now())
  const deleted = Boolean(d.deleted_at)
  // PO di un'altra area: in sola lettura (come i piani di manutenzione).
  const editable = p.canChange && !deleted && canEditPoArea(d.area, p.myArea, p.isSuperuser)
  const lockedMoney = !d.is_editable

  // ── Modifica ────────────────────────────────────────────────────
  const [editing, setEditing] = React.useState(false)
  const { draft, changed, set, isDirty, reset } = useRecordDraft<Draft>(d, () => toDraft(d))
  const v = editing ? draft : toDraft(d)
  const [busy, setBusy] = React.useState(false)
  const save = async () => {
    if (!draft.description.trim()) { toast.error('La descrizione è obbligatoria.'); return }
    const amount = draft.amount.trim() ? parseAmount(draft.amount) : null
    const costs = draft.costs_incurred.trim() ? parseAmount(draft.costs_incurred) : null
    if ((amount != null && !Number.isFinite(amount)) || (costs != null && !Number.isFinite(costs))) { toast.error('Importo o costi non validi.'); return }
    const value: Record<keyof Draft, unknown> = {
      description: draft.description.trim(), kind: draft.kind, offer_date: draft.offer_date, purchase_order: draft.purchase_order.trim(), invoice_number: draft.invoice_number.trim(),
      amount: amount != null ? amount.toFixed(2) : '0.00', costs_incurred: costs != null ? costs.toFixed(2) : null, notes: draft.notes, area: draft.area ? Number(draft.area) : null,
    }
    setBusy(true)
    try { await p.onPatch(Object.fromEntries(changed.map((k) => [k, value[k]])) as PoPatch, 'Purchase Order aggiornato'); setEditing(false) } finally { setBusy(false) }
  }
  const [menu, setMenu] = React.useState<HTMLElement | null>(null)
  const [allEvents, setAllEvents] = React.useState(false)
  React.useEffect(() => { setMenu(null); setEditing(false); setAllEvents(false) }, [d.id])

  // ── Flusso e tempi ──────────────────────────────────────────────
  const docsBy = (slot: DocumentSlot) => d.documents.filter((x) => x.kind === slot)
  const idx = STATUS_ORDER.indexOf(d.status)
  const next = nextStatus(d.status)
  const prev = prevStatus(d.status)
  const stepDate: Record<string, string | null | undefined> = { inserito: d.offer_date, inviato: d.sent_at, ricevuto: d.received_at, fatturato: d.invoiced_at }
  const since = stepDate[d.status] ? Math.max(0, Math.round((now - new Date(stepDate[d.status]!).getTime()) / DAY)) : null
  const waitLabel = { inserito: 'Offerta da inviare da', inviato: 'In attesa del PO da', ricevuto: 'Fattura da emettere da', fatturato: 'Ciclo completato in' }[d.status]
  const late = since != null && SOLLECITO[d.status] != null && since > SOLLECITO[d.status]
  const amount = num(d.amount) ?? 0
  const costs = num(d.costs_incurred)
  const margin = costs != null ? amount - costs : null
  const cust = d.customer_name || d.customer_placeholder || ''
  const steps = [
    { s: 'inserito', label: 'Offerta inserita', date: d.offer_date, slot: 'offer' as DocumentSlot, code: '', field: 'offer_date' as const, fieldLabel: "Data dell'offerta" },
    { s: 'inviato', label: 'Offerta inviata', date: d.sent_at, slot: null, code: '', field: null, fieldLabel: '' },
    { s: 'ricevuto', label: 'PO ricevuto', date: d.received_at, slot: 'po' as DocumentSlot, code: d.purchase_order, field: 'purchase_order' as const, fieldLabel: 'Numero PO' },
    { s: 'fatturato', label: 'Fatturato', date: d.invoiced_at, slot: 'invoice' as DocumentSlot, code: d.invoice_number, field: 'invoice_number' as const, fieldLabel: 'Numero fattura' },
  ]
  const scrollTo = (id: string) => document.getElementById(`po-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  const events = p.events ?? []
  const shownEvents = allEvents ? events : events.slice(0, 5)

  return (
    <RecordModal open onClose={p.onClose} ariaLabel={`Purchase Order ${d.id}`} compact
      watermark={`#${d.id}`}
      title={<><Box component="span" sx={{ ...mono, fontSize: 15, fontWeight: 500, opacity: 0.75 }}>#{d.id}</Box>{editing && !lockedMoney
        ? <BandTitleInput label="Descrizione" value={draft.description} onChange={set('description')} dirty={isDirty('description')} />
        : v.description.trim() || d.description}</>}
      status={<>
        {!editable && !deleted ? <BandChip><CampoIcon name="lock" size={11} />Sola lettura</BandChip> : null}
        {deleted ? <BandChip>Nel cestino</BandChip> : null}
        {editing ? <BandEditing /> : null}
      </>}
      subtitle={<>
        {d.client_name}{cust && cust !== d.client_name ? <> → {d.customer && p.onOpenCustomer
          ? <Box component="button" type="button" onClick={p.onOpenCustomer} sx={{ border: 0, background: 'none', p: 0, font: 'inherit', color: '#fff', fontWeight: 600, cursor: 'pointer', textDecoration: 'underline', textDecorationColor: 'rgb(255 255 255 / .4)', textUnderlineOffset: '3px' }}>{cust}</Box>
          : cust}</> : null}
        {' · '}offerta del {dIt(d.offer_date)}
      </>}
      tags={<>
        {/* Le proprietà del PO stanno qui (niente card «Dettagli»): stato, chi lo segue e area al volo,
            tipo e importo da «Modifica». Lo stato va solo di un passo, come i pulsanti del flusso. */}
        <BandProp label="Stato" disabled={!editable || editing || (!next && !prev)} editable={editing}
          options={[
            ...(prev ? [{ value: 'prev', label: <>Torna a {STATUS_LABEL[prev]}</> }] : []),
            { value: d.status, label: <b>{STATUS_LABEL[d.status]}</b>, selected: true },
            ...(next ? [{ value: 'next', label: NEXT_LABEL[next] }] : []),
          ]}
          onPick={(x) => { if (x === 'next') p.onAdvance(); else if (x === 'prev') p.onRevert() }}>
          <Box component="span" aria-hidden sx={{ width: 8, height: 8, borderRadius: '50%', border: '1.5px solid currentColor', background: 'linear-gradient(90deg, currentColor 50%, transparent 50%)' }} />
          <b>{STATUS_LABEL[d.status]}</b>
        </BandProp>
        <BandProp label="Seguito da" disabled={!editable} editable={editing} tone={!d.followed_by && d.status !== 'fatturato' ? 'warning' : undefined}
          options={[{ value: '', label: <Box component="span" sx={{ color: 'text.secondary' }}>Nessuno</Box>, selected: !d.followed_by }, ...p.users.map((u) => ({ value: String(u.id), label: u.label, selected: d.followed_by === u.id }))]}
          onPick={(x) => {
            const u = p.users.find((w) => String(w.id) === x)
            void p.onPatch({ followed_by: u ? u.id : null }, u ? `Seguito da ${u.label}` : 'Nessuno lo segue')
          }}>
          {d.followed_by_name ? <>seguito da <b>{d.followed_by_name}</b></> : <b>nessuno lo segue</b>}
        </BandProp>
        {!d.followed_by && editable && !editing && p.meId != null ? <BandAction onClick={() => void p.onPatch({ followed_by: p.meId! }, 'Lo segui tu')}>Lo seguo io</BandAction> : null}
        {d.area_label || p.areas?.length ? (
          <BandProp label="Area" disabled={!editable || !p.areas?.length} editable={editing}
            options={[{ value: '', label: <Box component="span" sx={{ color: 'text.secondary' }}>Senza area</Box>, selected: d.area == null }, ...(p.areas ?? []).map((a) => ({ value: String(a.id), label: a.label, selected: d.area === a.id }))]}
            onPick={(x) => void p.onPatch({ area: x ? Number(x) : null }, 'Area aggiornata')}>
            {d.area_label ? <>area <b>{d.area_label}</b></> : <b>senza area</b>}
          </BandProp>
        ) : null}
        <BandProp label="Tipo" editable={editing} dirty={isDirty('kind')}
          options={editing ? [{ value: 'ordinario', label: 'Ordinario', selected: draft.kind === 'ordinario' }, { value: 'extra', label: 'Extra', selected: draft.kind === 'extra' }] : undefined}
          onPick={set('kind')}>
          tipo <b>{(editing ? (draft.kind === 'extra' ? 'Extra' : 'Ordinario') : d.kind_label || d.kind).toLowerCase()}</b>
        </BandProp>
        <BandProp label="Importo" editable={editing && !lockedMoney && d.amount_mode === 'fisso'} dirty={isDirty('amount')}
          panel={editing && !lockedMoney && d.amount_mode === 'fisso' ? (close) => (
            <InputBase autoFocus value={draft.amount} placeholder="0,00" onChange={(e) => set('amount')(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') close() }} inputProps={{ 'aria-label': 'Importo' }}
              sx={{ width: '100%', height: 32, px: 1, fontSize: 13, ...mono, border: '1px solid', borderColor: 'archie.borderStrong', borderRadius: '6px' }} />
          ) : undefined}>
          <Box component="b" sx={mono}>{formatEuro(editing ? (parseAmount(draft.amount) || 0).toFixed(2) : amount)}</Box>
          {editing && lockedMoney ? <CampoIcon name="lock" size={11} /> : null}
        </BandProp>
        {margin != null && amount ? <BandProp label="Margine">margine <b>{Math.round((margin / amount) * 100)}%</b></BandProp> : null}
        {late && d.status !== 'fatturato' ? <BandProp label="Sollecito" tone="warning">da sollecitare · <b>{since}</b> giorni</BandProp> : null}
        <BandStat n={d.documents.length} one=" documento" many=" documenti" onClick={() => scrollTo('doc')} />
      </>}
      position={p.position} onPrev={p.onPrev} onNext={p.onNext}
      actions={<>
        {deleted ? (p.canChange ? <Button variant="outlined" onClick={p.onRestore} startIcon={<CampoIcon name="restore" size={15} />} sx={{ ...bandButtonSx, ...bandSolidSx }}>Ripristina</Button> : null)
          : !editing && editable && next ? <Button variant="outlined" startIcon={<CampoIcon name="arrowR" size={15} />} onClick={p.onAdvance} sx={{ ...bandButtonSx, ...bandSolidSx }}>{NEXT_LABEL[next]}</Button> : null}
        {!deleted ? <Tooltip title="Altre azioni"><IconButton aria-label="Altre azioni" onClick={(e) => setMenu(e.currentTarget)} sx={{ color: 'rgb(255 255 255 / .85)', '&:hover': { bgcolor: 'rgb(255 255 255 / .14)' } }}><CampoIcon name="more" /></IconButton></Tooltip> : null}
        <Menu anchorEl={menu} open={Boolean(menu)} onClose={() => setMenu(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
          <MenuItem disabled={!editable || editing} onClick={() => { setMenu(null); setEditing(true) }}><ListItemIcon><CampoIcon name="columns" size={16} /></ListItemIcon>Modifica</MenuItem>
          {editable && prev ? <MenuItem onClick={() => { setMenu(null); p.onRevert() }}><ListItemIcon><CampoIcon name="chevL" size={16} /></ListItemIcon>Torna a {STATUS_LABEL[prev]}</MenuItem> : null}
          <MenuItem disabled={!editable} onClick={() => { setMenu(null); p.onEdit() }}><ListItemIcon><CampoIcon name="filter" size={16} /></ListItemIcon>Tutti i campi (cliente, giornate)…</MenuItem>
          {d.purchase_order ? <MenuItem onClick={() => { setMenu(null); p.onCopy(d.purchase_order!) }}><ListItemIcon><CampoIcon name="copy" size={16} /></ListItemIcon>Copia il numero PO</MenuItem> : null}
          <MenuItem disabled={!p.canDelete} onClick={() => { setMenu(null); p.onDelete() }} sx={{ color: 'error.main' }}><ListItemIcon sx={{ color: 'error.main' }}><CampoIcon name="trash" size={16} /></ListItemIcon>Elimina</MenuItem>
        </Menu>
      </>}
      editing={editing} dirtyCount={editing ? changed.length : 0} saving={busy} onSave={() => void save()} onDiscard={() => { reset(); setEditing(false) }}>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1fr) 320px' }, gap: 2, alignItems: 'start' }}>
        {/* ── Colonna principale ── */}
        <Box sx={{ display: 'grid', gap: 2, minWidth: 0 }}>
          <RecordSection icon="activity" title="Flusso" end={d.status === 'fatturato' ? <Box component="span" sx={{ fontSize: 11, fontWeight: 600, px: 0.75, py: '1px', borderRadius: '5px', bgcolor: 'success.light', color: 'success.main' }}>Completato il {dIt(d.invoiced_at)}</Box> : undefined}>
            {steps.map((st, j) => {
              const done = j <= idx
              const cur = j === idx + 1
              const docs = st.slot ? docsBy(st.slot) : []
              return (
                <Box key={st.s} sx={{
                  display: 'grid', gridTemplateColumns: '24px 1fr auto', gap: 1.5, position: 'relative', pb: j < 3 ? 1.75 : 0,
                  '&::before': j < 3 ? { content: '""', position: 'absolute', left: 11, top: 24, bottom: 0, width: 2, bgcolor: j < idx ? 'primary.main' : 'divider' } : undefined,
                }}>
                  <Box sx={{
                    width: 24, height: 24, borderRadius: '50%', display: 'grid', placeItems: 'center', zIndex: 1, fontSize: 11, fontWeight: 700,
                    bgcolor: done ? 'primary.main' : 'background.paper', color: done ? 'primary.contrastText' : cur ? 'primary.main' : 'text.secondary',
                    boxShadow: (t) => done ? 'none' : cur ? `inset 0 0 0 2px ${t.palette.primary.main}, 0 0 0 4px ${t.palette.archie.field}` : `inset 0 0 0 2px ${t.palette.archie.borderStrong}`,
                  }}>{done ? <CheckIcon sx={{ fontSize: 14 }} /> : j + 1}</Box>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontSize: 13, fontWeight: done || cur ? 600 : 500, color: done || cur ? 'text.primary' : 'text.secondary', lineHeight: '24px' }}>{st.label}</Typography>
                    <Typography sx={{ fontSize: 11.5, color: cur ? 'primary.main' : 'text.secondary', fontWeight: cur ? 600 : 400 }}>
                      {editing && st.s === 'inserito' ? null : done ? dIt(st.date) : cur ? 'prossimo passo' : 'da fare'}
                      {!editing && done && st.code ? <> · <Box component="span" sx={mono}>{st.code}</Box></> : null}
                    </Typography>
                    {editing && st.field ? (
                      <InputBase type={st.field === 'offer_date' ? 'date' : 'text'} value={draft[st.field]} onChange={(e) => set(st.field!)(e.target.value)} placeholder={st.fieldLabel}
                        inputProps={{ 'aria-label': st.fieldLabel }}
                        sx={{ mt: 0.5, width: 180, height: 28, px: 1, fontSize: 12.5, ...(st.field === 'offer_date' ? {} : mono), bgcolor: 'background.paper', borderRadius: '6px',
                          border: '1px solid', borderStyle: isDirty(st.field) ? 'solid' : 'dashed', borderColor: isDirty(st.field) ? 'warning.main' : 'archie.borderStrong', '&.Mui-focused': { borderStyle: 'solid', borderColor: 'primary.main' } }} />
                    ) : null}
                  </Box>
                  {st.slot && done ? (
                    <Button size="small" variant="outlined" onClick={() => scrollTo('doc')} startIcon={<CampoIcon name={docs.length ? 'file' : 'upload'} size={13} />}
                      sx={{ alignSelf: 'start', minHeight: 24, height: 24, px: 1, fontSize: 11.5, ...(docs.length ? { bgcolor: 'archie.field', color: 'primary.main', borderColor: 'archie.fieldLine' } : { borderStyle: 'dashed', color: 'text.secondary' }) }}>
                      {docs.length ? `${DOCUMENT_SLOT_LABEL[st.slot]}${docs.length > 1 ? ` · ${docs.length}` : ''}` : `${DOCUMENT_SLOT_LABEL[st.slot]} mancante`}
                    </Button>
                  ) : <span />}
                </Box>
              )
            })}
          </RecordSection>

          <RecordSection icon="euro" title="Importo" end={lockedMoney ? (
            <Tooltip title="Descrizione e importo si modificano solo in stato Inserito: riporta il PO indietro dal ⋯ per cambiarli.">
              <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, fontSize: 11, fontWeight: 600, color: 'text.secondary', bgcolor: 'archie.neutralBg', borderRadius: '5px', px: 0.875, py: '1px' }}><CampoIcon name="lock" size={11} />Bloccato dopo l'invio</Box>
            </Tooltip>
          ) : undefined}>
            <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1.25, flexWrap: 'wrap', mb: 1 }}>
              <Typography component="b" sx={{ fontSize: 22, fontWeight: 650, letterSpacing: '-0.015em', fontVariantNumeric: 'tabular-nums' }}>{formatEuro(amount)}</Typography>
              <Typography component="span" sx={{ fontSize: 12, color: 'text.secondary' }}>
                {d.amount_mode === 'giornate' && d.days && d.daily_rate ? `${fmtNumber(Number(d.days))} giornate × ${formatEuro(d.daily_rate)}` : 'valore fisso'}
              </Typography>
            </Box>
            {(() => {
              // Come la card «Periodo» dei Contratti: barra dei costi sull'importo e una frase sul margine.
              const spent = costs != null && amount > 0 ? Math.min(costs / amount, 1) : 0
              const loss = margin != null && margin < 0
              const pct = margin != null && amount ? Math.round((margin / amount) * 100) : null
              return (
                <>
                  <Box aria-hidden sx={{ position: 'relative', height: 18, display: 'flex', alignItems: 'center' }}>
                    <Box sx={{ position: 'absolute', left: 0, right: 0, height: 6, borderRadius: 6, bgcolor: 'archie.neutralBg' }} />
                    {spent > 0 ? <Box sx={{ position: 'absolute', left: 0, width: `${spent * 100}%`, height: 6, borderRadius: 6, bgcolor: loss ? 'error.main' : 'primary.main', opacity: 0.9 }} /> : null}
                  </Box>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, mt: 0.5, fontSize: 11.5, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
                    <span>{costs != null ? `costi ${formatEuro(costs)}` : 'costi —'}</span>
                    <span>importo {formatEuro(amount)}</span>
                  </Box>
                  <Box data-testid="po-margin" sx={{ mt: 1.5, p: '9px 12px', borderRadius: '8px', bgcolor: loss ? 'error.light' : 'archie.neutralBg' }}>
                    <Typography sx={{ fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: loss ? 'error.main' : 'text.primary' }}>
                      {margin == null ? 'Margine da calcolare' : loss ? `In perdita di ${formatEuro(-margin)}` : `Margine ${formatEuro(margin)}${pct != null ? ` · ${pct}%` : ''}`}
                    </Typography>
                    <Typography sx={{ fontSize: 12, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
                      {costs == null ? 'Inserisci i costi sostenuti per vedere il margine.' : `Costi sostenuti ${formatEuro(costs)} su ${formatEuro(amount)}.`}
                    </Typography>
                  </Box>
                </>
              )
            })()}
            {editing ? (
              <Box sx={{ mt: 1.5, maxWidth: 220 }}>
                <RecordField editing label="Costi sostenuti" value={draft.costs_incurred} onChange={set('costs_incurred')} dirty={isDirty('costs_incurred')} mono placeholder="0,00" />
              </Box>
            ) : null}
            {editing && (lockedMoney || d.amount_mode === 'giornate') ? (
              <Typography sx={{ mt: 1.25, fontSize: 11.5, color: 'text.secondary' }}>
                {lockedMoney ? 'Descrizione e importo si modificano solo in «Inserito»: riporta il PO indietro dal ⋯.' : 'Giornate e tariffa si cambiano da «Tutti i campi…»: l\'importo è calcolato.'}
              </Typography>
            ) : null}
          </RecordSection>

          <PoReportPanel detail={d} editable={editable} onChanged={p.onReportChanged} />

          <Box id="po-doc" sx={{ scrollMarginTop: 16 }}>
            <RecordSection icon="folder" title={<>Documenti<Box component="span" sx={{ ml: 0.75, fontSize: 12, fontWeight: 400, color: 'text.secondary' }}>{d.documents.length}</Box></>}>
              <Box sx={{ display: 'grid', gap: 2 }}>
                {SLOTS.map((slot) => {
                  const docs = docsBy(slot)
                  return (
                    <Box key={slot}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
                        <Typography component="h4" sx={{ fontSize: 12, fontWeight: 600, color: 'text.secondary' }}>{DOCUMENT_SLOT_LABEL[slot]}<Box component="span" sx={{ ml: 0.75, fontWeight: 400 }}>{docs.length}</Box></Typography>
                        {editable ? (
                          <>
                            <input type="file" accept="application/pdf" hidden ref={(el) => { fileRefs.current[slot] = el }}
                              onChange={(e) => { const f = e.target.files?.[0]; if (f) p.onUploadDocument(slot, f); e.target.value = '' }} />
                            <Button size="small" sx={{ ml: 'auto' }} startIcon={p.uploadingSlot === slot ? <CircularProgress size={12} /> : <CampoIcon name="upload" size={14} />}
                              disabled={p.uploadingSlot != null} onClick={() => fileRefs.current[slot]?.click()}>Aggiungi PDF</Button>
                          </>
                        ) : null}
                      </Box>
                      {docs.length ? (
                        <FileTiles ariaLabel={DOCUMENT_SLOT_LABEL[slot]} items={docs.map((doc) => ({
                          key: doc.id, name: doc.filename || 'documento.pdf', url: doc.url, mime: 'application/pdf',
                          meta: `${dIt(doc.uploaded_at)}${doc.uploaded_by_username ? ` · ${doc.uploaded_by_username}` : ''}`,
                          extra: editable ? (
                            <Tooltip title="Elimina documento">
                              <span><IconButton size="small" aria-label={`Elimina ${doc.filename || 'documento'}`} onClick={() => p.onDeleteDocument(doc.id)} disabled={p.deletingDocId === doc.id}>
                                {p.deletingDocId === doc.id ? <CircularProgress size={14} /> : <CampoIcon name="trash" size={15} />}
                              </IconButton></span>
                            </Tooltip>
                          ) : undefined,
                        }))} />
                      ) : <RecordEmpty>Nessun PDF.</RecordEmpty>}
                    </Box>
                  )
                })}
              </Box>
              <Typography sx={{ display: 'flex', gap: 0.75, alignItems: 'center', mt: 1.25, fontSize: 11, color: 'text.disabled' }}><CampoIcon name="file" size={12} />I PDF si possono caricare anche dopo il cambio di stato.</Typography>
            </RecordSection>
          </Box>

          <RecordSection icon="note" title="Note">
            {editing ? <RecordNotes value={draft.notes} onChange={set('notes')} dirty={isDirty('notes')} placeholder="Note interne sul Purchase Order" />
              : d.notes ? <Typography sx={{ fontSize: 13, lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>{d.notes}</Typography> : <RecordEmpty>Nessuna nota.</RecordEmpty>}
          </RecordSection>
        </Box>

        {/* ── Colonna laterale ── */}
        <Box component="aside" aria-label="Purchase Order" sx={{ display: 'grid', gap: 2, minWidth: 0 }}>
          <RecordSection icon="clock" title="Tempo">
            {/* Da quanto è ferma l'ultima tappa e la soglia del sollecito; a PO fatturato, la durata del ciclo. */}
            <TimeBar ariaLabel="Tempo del flusso" head={waitLabel}
              badge={d.status === 'fatturato' ? 'Completato' : late ? 'Da sollecitare' : 'Nei tempi'}
              tone={late && d.status !== 'fatturato' ? 'warning' : null}
              start={new Date(d.status === 'fatturato' ? d.offer_date : stepDate[d.status] ?? d.offer_date).getTime()}
              end={d.status === 'fatturato' && d.invoiced_at ? new Date(d.invoiced_at).getTime() : null}
              due={d.status !== 'fatturato' && stepDate[d.status] && SOLLECITO[d.status] != null ? new Date(stepDate[d.status]!).getTime() + SOLLECITO[d.status] * DAY : null}
              footStart={d.status === 'fatturato' ? `offerta ${dIt(d.offer_date)}` : `${STATUS_LABEL[d.status].toLowerCase()} ${dIt(stepDate[d.status])}`}
              footEnd={d.status === 'fatturato' ? `fatturato ${dIt(d.invoiced_at)}` : SOLLECITO[d.status] != null && stepDate[d.status] ? `sollecito ${dIt(new Date(new Date(stepDate[d.status]!).getTime() + SOLLECITO[d.status] * DAY).toISOString())}` : ''} />
          </RecordSection>

          {p.events ? (
            <RecordSection icon="history" title="Attività recente">
              {events.length === 0 ? <RecordEmpty>Nessuna attività registrata.</RecordEmpty> : (
                <Box sx={{ display: 'grid', gap: 1.25 }}>
                  {shownEvents.map((e) => (
                    <Box key={e.id} sx={{ display: 'grid', gridTemplateColumns: '18px 1fr', columnGap: 1, fontSize: 12, color: 'text.secondary', '& b': { color: 'text.primary', fontWeight: 600 } }}>
                      <Box sx={{ color: 'text.disabled', pt: '2px' }}><CampoIcon name={e.action === 'create' ? 'plus' : 'history'} size={13} /></Box>
                      <span><b>{e.actor_username || 'Sistema'}</b> {describePoEvent(e)}</span>
                      <span />
                      <Box component="time" sx={{ fontSize: 11 }}>{new Date(e.created_at).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</Box>
                    </Box>
                  ))}
                  {events.length > 5 ? <Button size="small" sx={{ justifySelf: 'start', px: 0.5, minWidth: 0 }} onClick={() => setAllEvents((x) => !x)}>{allEvents ? 'Mostra meno' : `Mostra tutte (${events.length})`}</Button> : null}
                </Box>
              )}
            </RecordSection>
          ) : null}
        </Box>
      </Box>
    </RecordModal>
  )
}
