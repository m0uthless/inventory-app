import { useWaitingReasonMeta, waitingReasonLabel } from '../settings/publicSettings'
import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { Avatar, Box, Button, ButtonBase, CircularProgress, IconButton, InputBase, ListItemIcon, Menu, MenuItem, Popover, Tooltip, Typography } from '@mui/material'
import EditIcon from '@mui/icons-material/EditOutlined'
import CheckIcon from '@mui/icons-material/Check'
import ChatBubbleOutlineIcon from '@mui/icons-material/ChatBubbleOutline'
import AddIcon from '@mui/icons-material/Add'

import { api } from '@shared/api/client'
import { useToast } from '@shared/ui/toast'
import { buildQuery } from '@shared/utils/nav'
import { copyToClipboard } from '@shared/utils/clipboard'
import {
  BandEditing, BandProp, BandStat, CampoIcon, RecordEmpty, RecordLoader, RecordModal, RecordNotes, RecordRow, RecordRows,
  RecordSection, RecordSelect, bandButtonSx, bandSolidSx, recordMono as mono, useRecordDraft,
} from '../../ui/campo'
import { inventoryDrawerPath } from '../../utils/entityPaths'
import { useAuth } from '../../auth/AuthProvider'
import { PERMS } from '../../auth/perms'
import IssueProcedure, { NextStepCard } from './IssueProcedure'
import { useIssueWiki } from './useIssueWiki'
import { IssuePriorityMark, IssueStatusBadge } from './IssueBadges'
import { assigneeChoices, canSelfAssign, keepsAssignee } from './issueUsers'
import {
  PRIORITY_META, STATUS_META, fmtIssueDate, fmtIssueDateTime,
  issueAuthorInitials, issueAuthorName, issueInventoryLabel,
  type AreaOption,
  type CategoryOption, type IssueComment, type IssueRow, type UserOption,
} from './types'
import { fetchAll } from '../../api/fetchAll'
import IssueAttachments from './IssueAttachments'
import SiteReferent from './SiteReferent'
import InventoryCredentials from '../inventory/InventoryCredentials'

/*
 * Finestra della issue (DESIGN.md › Record window, anteprima design-previews/iss-base.html, variante A):
 * testata con stato, collegamenti e l'azione principale (risolvi o riapri); al centro prossimo passo e
 * procedura Wiki, descrizione, attività con il commento in fondo; a lato dettagli, tempo e dove intervenire.
 * I dati si leggono come testo e «Modifica» nel ⋯ li trasforma in campi; stato, priorità e assegnatario
 * si cambiano al volo con un clic (cambiano di continuo), con «Annulla» nel messaggio.
 */

export type IssueEvent = {
  id: number
  created_at: string
  action: string
  actor_username?: string | null
  changes?: Record<string, { from?: unknown; to?: unknown } | [unknown, unknown]> | null
}

export type IssuePatch = Partial<Pick<IssueRow, 'status' | 'waiting_reason' | 'priority' | 'assigned_to' | 'area' | 'category' | 'due_date' | 'servicenow_id' | 'customer' | 'customer_placeholder' | 'site' | 'inventory' | 'title' | 'description'>>

type Props = {
  issue: IssueRow | null
  position?: string
  onPrev?: () => void
  onNext?: () => void
  onClose: () => void
  comments: IssueComment[]
  commentsLoading: boolean
  /** Eventi di audit della issue (null = permesso mancante o non caricati). */
  events?: IssueEvent[] | null
  newComment: string
  sendingComment: boolean
  onNewCommentChange: (v: string) => void
  onSendComment: () => void
  users: UserOption[]
  /** Aree selezionabili nei Dettagli. */
  areas?: AreaOption[]
  categories: CategoryOption[]
  meId?: number
  /** Salvataggio di uno o più campi (con annulla, gestito dal chiamante). */
  onPatch: (patch: IssuePatch, label: string) => Promise<void> | void
  /** Dopo un allegato aggiunto o tolto: la pagina ricarica l'attività. */
  onActivityChanged?: () => void
  /** Modulo completo della issue. */
  onEdit: () => void
  onDelete: () => void
  onLinkInventory: () => void
  onOpenServiceNow: (number: string) => void
}

const DAY = 864e5

const FIELD_LABEL: Record<string, string> = {
  status: 'lo stato', priority: 'la priorità', assigned_to: "l'assegnatario", area: "l'area", due_date: 'la scadenza',
  category: 'la categoria', servicenow_id: 'il caso ServiceNow', title: 'il titolo', description: 'la descrizione',
  waiting_reason: 'la causale di attesa', inventory: "l'inventario collegato", site: 'il sito', customer: 'il cliente', opened_at: "la data di apertura",
}
const fmtVal = (field: string, v: unknown): string => {
  if (v == null || v === '') return '—'
  if (field === 'status') return STATUS_META[String(v)]?.label ?? String(v)
  if (field === 'priority') return PRIORITY_META[String(v)]?.label ?? String(v)
  if (field === 'waiting_reason') return waitingReasonLabel(String(v))
  if (Array.isArray(v)) return v.join(', ')
  if (typeof v === 'object') return '…'
  return String(v)
}
/** Descrizione leggibile di un evento di audit. */
function describeEvent(e: IssueEvent): React.ReactNode {
  if (e.action === 'create') return 'ha aperto la issue'
  if (e.action === 'delete') return 'ha eliminato la issue'
  if (e.action === 'restore') return 'ha ripristinato la issue'
  const ch = Object.entries(e.changes ?? {}).filter(([k]) => k !== 'updated_at')
  if (!ch.length) return 'ha modificato la issue'
  return ch.map(([k, v], i) => {
    // Due formati nell'audit: {from, to} (recente) e [from, to] (storico).
    const [from, to] = Array.isArray(v) ? v : [v?.from, v?.to]
    if (k === 'allegati') {
      return <React.Fragment key={k}>{i ? '; ' : ''}{to ? <>ha allegato <b>{String(to)}</b></> : <>ha tolto l'allegato <b>{String(from)}</b></>}</React.Fragment>
    }
    return (
      <React.Fragment key={k}>
        {i ? '; ' : ''}ha cambiato {FIELD_LABEL[k] ?? k}
        {['description'].includes(k) ? null : <> da <b>{fmtVal(k, from)}</b> a <b>{fmtVal(k, to)}</b></>}
      </React.Fragment>
    )
  })
}
const durText = (ms: number) => {
  const m = Math.round(Math.abs(ms) / 6e4)
  if (m < 60) return `${m} ${m === 1 ? 'minuto' : 'minuti'}`
  const h = Math.round(Math.abs(ms) / 36e5)
  const g = Math.floor(h / 24)
  return g >= 1 ? `${g} ${g === 1 ? 'giorno' : 'giorni'}` : `${h} ${h === 1 ? 'ora' : 'ore'}`
}

/** Da quanto è aperta e quanto manca alla scadenza (DESIGN.md › Detail card). */
function OpenTimeline({ issue, events }: { issue: IssueRow; events?: IssueEvent[] | null }) {
  const [now] = React.useState(() => Date.now())
  const opened = new Date(issue.opened_at || issue.created_at).getTime()
  const closedAt = issue.closed_at ? new Date(issue.closed_at).getTime() : null
  const end = closedAt ?? now
  const due = issue.due_date ? new Date(issue.due_date + 'T18:00:00').getTime() : null
  const isClosed = issue.status === 'resolved' || issue.status === 'closed'
  const over = !isClosed && due != null && now > due
  const left = due != null ? due - now : null
  const span = Math.max((due && due > end ? due : end + Math.max((end - opened) * 0.25, DAY / 2)) - opened, 1)
  const pos = (t: number) => Math.max(0, Math.min(100, ((t - opened) / span) * 100))
  const tone = over ? 'error' : left != null && left < DAY * 1.5 && !isClosed ? 'warning' : null
  return (
    <Box component="section" aria-label="Tempo dall'apertura">
      <Box sx={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 1.5 }}>
        <Box>
          <Typography component="span" sx={{ display: 'block', fontSize: 11, color: 'text.secondary' }}>{isClosed ? 'Rimasta aperta' : 'Aperta da'}</Typography>
          <Typography component="b" sx={{ fontSize: 18, fontWeight: 650, letterSpacing: '-0.01em', fontVariantNumeric: 'tabular-nums' }}>{durText(end - opened)}</Typography>
        </Box>
        <Box component="span" sx={{
          fontSize: 11, fontWeight: 600, px: 0.75, py: '1px', borderRadius: '5px', whiteSpace: 'nowrap',
          bgcolor: tone ? `${tone}.light` : 'archie.neutralBg', color: tone ? `${tone}.main` : 'text.secondary',
        }}>
          {isClosed ? `Chiusa il ${fmtIssueDate(issue.closed_at)}` : due == null ? 'Senza scadenza' : over ? `Scaduta da ${durText(left!)}` : `Scade tra ${durText(left!)}`}
        </Box>
      </Box>
      <Box sx={{ position: 'relative', height: 22, mt: 2, mx: 0.75 }}>
        <Box sx={{ position: 'absolute', left: 0, right: 0, top: 10, height: 2, background: (t) => `repeating-linear-gradient(90deg, ${t.palette.archie.borderStrong} 0 4px, transparent 4px 8px)` }} />
        <Box sx={{ position: 'absolute', left: 0, top: 9, height: 4, borderRadius: 2, width: `${pos(end)}%`, bgcolor: over ? 'error.main' : 'primary.main' }} />
        <Tooltip title={`Aperta il ${fmtIssueDate(issue.opened_at) || fmtIssueDateTime(issue.created_at)}`}>
          <Box sx={{ position: 'absolute', top: 5, left: 0, width: 12, height: 12, ml: '-6px', borderRadius: '50%', bgcolor: 'primary.main', border: '2px solid', borderColor: 'background.paper', boxShadow: (t) => `0 0 0 1px ${t.palette.primary.main}` }} />
        </Tooltip>
        {visibleEvents(events).filter((e) => e.action !== 'create').map((e) => {
          const t = new Date(e.created_at).getTime()
          if (t < opened || t > end) return null
          return (
            <Tooltip key={e.id} title={<>{e.actor_username ? <b>{e.actor_username} </b> : null}{describeEvent(e)} · {fmtIssueDateTime(e.created_at)}</>}>
              <Box sx={{ position: 'absolute', top: 6, left: `${pos(t)}%`, width: 10, height: 10, ml: '-5px', borderRadius: '50%', bgcolor: 'primary.main', border: '2px solid', borderColor: 'background.paper', boxShadow: (th) => `0 0 0 1px ${th.palette.primary.main}`, cursor: 'default' }} />
            </Tooltip>
          )
        })}
        {!isClosed ? (
          <Box sx={{ position: 'absolute', top: 0, bottom: 0, width: 2, ml: '-1px', left: `${pos(now)}%`, bgcolor: 'text.primary', borderRadius: 1 }}>
            <Box component="span" sx={{
              position: 'absolute', top: -15, fontSize: 10, fontWeight: 650, letterSpacing: '0.06em', color: 'text.primary',
              ...(pos(now) > 88 ? { right: 4 } : pos(now) < 8 ? { left: 4 } : { left: '50%', transform: 'translateX(-50%)' }),
            }}>ORA</Box>
          </Box>
        ) : null}
        {due != null ? <Box sx={{ position: 'absolute', top: 3, height: 16, width: 2, ml: '-1px', left: `${pos(due)}%`, bgcolor: 'text.secondary', borderRadius: 1 }} /> : null}
      </Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
        <span>{fmtIssueDate(issue.opened_at) || fmtIssueDate(issue.created_at)}</span>
        <span>{due != null ? `Scadenza ${fmtIssueDate(issue.due_date)}` : ''}</span>
      </Box>
    </Box>
  )
}

const PRIORITY_LEVEL: Record<string, number> = { low: 1, medium: 2, high: 3, critical: 4 }
/** Tacche della priorità sulla testata (bianche su verde). */
function PriorityBars({ priority }: { priority: string }) {
  const n = PRIORITY_LEVEL[priority] ?? 0
  return (
    <Box component="span" aria-hidden sx={{ display: 'inline-flex', gap: '2px' }}>
      {[1, 2, 3, 4].map((i) => <Box key={i} component="span" sx={{ width: 3, height: 10, borderRadius: '1px', bgcolor: i <= n ? '#fff' : 'rgb(255 255 255 / .3)' }} />)}
    </Box>
  )
}

type Milestone = { at: number; title: string; sub: string; tone?: 'error' | 'success' | 'now' }
const pairOf = (v: unknown): [unknown, unknown] | null => {
  if (!v) return null
  if (Array.isArray(v)) return [v[0], v[1]]
  const o = v as { from?: unknown; to?: unknown }
  return [o.from, o.to]
}

/** Tappe della issue (apertura, presa in carico, scadenza, chiusura o oggi): si aprono dalla freccia di «Tempo». */
function Milestones({ issue, events }: { issue: IssueRow; events?: IssueEvent[] | null }) {
  const [now] = React.useState(() => Date.now())
  const opened = new Date(issue.opened_at || issue.created_at).getTime()
  const author = issue.created_by_full_name || issue.created_by_username
  const items: Milestone[] = [{ at: opened, title: 'Aperta', sub: `${fmtIssueDateTime(issue.opened_at || issue.created_at)}${author ? ` · da ${author}` : ''}` }]
  // Presa in carico: la prima modifica che la mette in lavorazione o le dà un assegnatario.
  const take = [...(events ?? [])].filter((e) => e.action === 'update').sort((a, b) => a.created_at.localeCompare(b.created_at)).find((e) => {
    const st = pairOf(e.changes?.status)
    const as = pairOf(e.changes?.assigned_to)
    return (st && st[1] === 'in_progress') || (as && as[1] != null && as[1] !== '')
  })
  if (take) {
    const at = new Date(take.created_at).getTime()
    items.push({ at, title: 'Presa in carico', sub: `${fmtIssueDateTime(take.created_at)} · dopo ${durText(at - opened)}${take.actor_username ? ` · ${take.actor_username}` : ''}` })
  }
  const isClosed = issue.status === 'resolved' || issue.status === 'closed'
  const closedAt = issue.closed_at ? new Date(issue.closed_at).getTime() : null
  if (issue.due_date) {
    const due = new Date(`${issue.due_date}T18:00:00`).getTime()
    const over = !isClosed && now > due
    items.push({ at: due, title: over ? 'Scadenza superata' : 'Scadenza', tone: over ? 'error' : undefined,
      sub: `${fmtIssueDate(issue.due_date)}${over ? ` · ${durText(now - due)} fa` : !isClosed && due > now ? ` · fra ${durText(due - now)}` : ''}` })
  }
  if (isClosed && closedAt != null) items.push({ at: closedAt, title: issue.status === 'closed' ? 'Chiusa' : 'Risolta', tone: 'success', sub: `${fmtIssueDateTime(issue.closed_at)} · dopo ${durText(closedAt - opened)}` })
  else items.push({ at: now, title: 'Oggi', tone: 'now', sub: `aperta da ${durText(now - opened)}` })
  items.sort((a, b) => a.at - b.at)
  return (
    <Box component="ol" aria-label="Tappe" sx={{ listStyle: 'none', m: 0, p: '16px 0 0', display: 'grid' }}>
      {items.map((it, i) => (
        <Box component="li" key={`${it.title}-${i}`} sx={{
          position: 'relative', display: 'grid', gridTemplateColumns: '12px 1fr', gap: 1.25, pb: i < items.length - 1 ? 1.25 : 0,
          '&::after': i < items.length - 1 ? { content: '""', position: 'absolute', left: 5, top: 16, bottom: 0, width: 2, borderRadius: 1, bgcolor: 'archie.borderStrong' } : undefined,
        }}>
          <Box component="span" sx={{
            width: 12, height: 12, mt: '3px', borderRadius: '50%',
            bgcolor: it.tone === 'now' ? 'background.paper' : it.tone === 'error' ? 'error.main' : it.tone === 'success' ? 'success.main' : 'primary.main',
            border: it.tone === 'now' ? '2px solid' : 0, borderColor: 'text.secondary',
          }} />
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: 12.5, fontWeight: 600, color: it.tone === 'error' ? 'error.main' : 'text.primary' }}>{it.title}</Typography>
            <Typography sx={{ fontSize: 11.5, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{it.sub}</Typography>
          </Box>
        </Box>
      ))}
    </Box>
  )
}

type Draft = { title: string; description: string; due_date: string; category: string; servicenow_id: string; site: string }
const toDraft = (i: IssueRow): Draft => ({
  title: i.title ?? '', description: i.description ?? '', due_date: i.due_date ?? '', category: i.category ? String(i.category) : '',
  servicenow_id: i.servicenow_id ?? '', site: i.site ? String(i.site) : '',
})

/** Valore che si cambia al volo: clic, menu, scelta (stato, priorità, assegnatario). */
export default function IssueDetail(p: Props) {
  return p.issue ? <IssueWindow {...p} issue={p.issue} /> : null
}

function IssueWindow(p: Props & { issue: IssueRow }) {
  // Motivi dell'attesa dall'elenco delle Impostazioni di Archie (spec 2026-11-23).
  const WAITING_REASON_META = useWaitingReasonMeta()
  const { issue } = p
  const navigate = useNavigate()
  const toast = useToast()
  const sites = useCustomerSites(!issue.is_customer_placeholder ? issue.customer : null)
  const { hasPerm } = useAuth()
  const wiki = useIssueWiki(issue.id, hasPerm(PERMS.wiki.page.view))
  const closed = issue.status === 'closed'
  const resolved = issue.status === 'resolved'
  // Issue di un'altra area: sola lettura (il backend risponde 403 a ogni scrittura).
  const otherArea = issue.can_edit === false
  const canChange = hasPerm(PERMS.issues.issue.change) && !closed && !otherArea
  // Cambio d'area al volo: un assegnatario che non fa parte della nuova area si toglie.
  const pickArea = (areaId: number | null) => {
    if (areaId === issue.area) return
    const keep = keepsAssignee(p.users, issue.assigned_to, areaId)
    if (keep) void p.onPatch({ area: areaId }, 'Area aggiornata')
    else void p.onPatch({ area: areaId, assigned_to: null }, "Area aggiornata. L'assegnatario non fa parte della nuova area: è stato tolto.")
  }

  // ── Modifica: «Modifica» nel ⋯ trasforma i dati in campi; un solo salvataggio ──
  const [editing, setEditing] = React.useState(false)
  const { draft, changed, set, isDirty, reset } = useRecordDraft<Draft>(issue, () => toDraft(issue))
  const v = editing ? draft : toDraft(issue)
  const [busy, setBusy] = React.useState(false)
  const stopEditing = () => { reset(); setEditing(false) }
  const save = async () => {
    if (!draft.title.trim()) { toast.error('Il titolo è obbligatorio.'); return }
    const value: Record<keyof Draft, unknown> = {
      title: draft.title.trim(), description: draft.description, due_date: draft.due_date || null, category: draft.category ? Number(draft.category) : null,
      servicenow_id: draft.servicenow_id.trim(), site: draft.site ? Number(draft.site) : null,
    }
    const patch = Object.fromEntries(changed.map((k) => [k, value[k]])) as IssuePatch
    // Cambiando sito l'inventario collegato (che sta in un altro sito) si scollega, come prima.
    if (changed.includes('site') && issue.inventory) patch.inventory = null
    setBusy(true)
    try { await p.onPatch(patch, changed.includes('site') && issue.inventory ? 'Issue aggiornata, inventario scollegato' : 'Issue aggiornata'); setEditing(false) } finally { setBusy(false) }
  }
  const blocked = () => { if (editing && changed.length) { toast.error('Salva o annulla le modifiche prima di aprire un altro record.'); return true } return false }
  const go = (path: string) => { if (!blocked()) { p.onClose(); navigate(path) } }

  const [attCount, setAttCount] = React.useState(issue.attachments_count ?? 0)
  React.useEffect(() => { setAttCount(issue.attachments_count ?? 0) }, [issue.id, issue.attachments_count])
  const [menu, setMenu] = React.useState<HTMLElement | null>(null)
  const [custEl, setCustEl] = React.useState<HTMLElement | null>(null)
  React.useEffect(() => { setMenu(null); setEditing(false) }, [issue.id])

  // ── Testata ─────────────────────────────────────────────────────
  const now = Date.now()
  const due = issue.due_date ? new Date(`${issue.due_date}T18:00:00`).getTime() : null
  const over = !closed && !resolved && due != null && now > due
  const soon = !closed && !resolved && due != null && !over && due - now < DAY * 1.5
  const customerLabel = issue.customer_name || issue.customer_placeholder || 'Cliente'
  const scrollTo = (id: string) => document.getElementById(`iss-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  const bandLink = (label: React.ReactNode, onClick: () => void) => (
    <ButtonBase onClick={onClick} sx={{ font: 'inherit', color: '#fff', fontWeight: 600, verticalAlign: 'baseline', textDecoration: 'underline', textDecorationColor: 'rgb(255 255 255 / .4)', textUnderlineOffset: '3px', '&:hover': { textDecorationColor: '#fff' }, '&.Mui-focusVisible': { outline: '2px solid rgb(255 255 255 / .6)', borderRadius: '3px' } }}>{label}</ButtonBase>
  )

  // ── Al volo: stato (con la causale di attesa), priorità, assegnatario ──
  const statusOptions = [
    ...['open', 'in_progress'].map((s) => ({ value: s, label: <IssueStatusBadge status={s} />, selected: issue.status === s })),
    ...Object.entries(WAITING_REASON_META).map(([k, m]) => ({ value: `waiting:${k}`, label: <><IssueStatusBadge status="waiting" /><Box component="span" sx={{ fontSize: 12, color: 'text.secondary' }}>{m.label}</Box></>, selected: issue.status === 'waiting' && issue.waiting_reason === k })),
    { value: 'resolved', label: <IssueStatusBadge status="resolved" />, selected: resolved },
    { value: 'closed', label: <IssueStatusBadge status="closed" />, selected: closed },
  ]
  const pickStatus = (val: string) => {
    if (val.startsWith('waiting:')) void p.onPatch({ status: 'waiting', waiting_reason: val.slice(8) }, 'Stato aggiornato')
    else void p.onPatch({ status: val, waiting_reason: '' }, 'Stato aggiornato')
  }
  const issueLink = `${window.location.origin}/issues${buildQuery({ open: issue.id })}`

  return (
    <RecordModal open onClose={p.onClose} ariaLabel={`Issue ${issue.id}`} compact
      watermark={`#${issue.id}`}
      title={<><Box component="span" sx={{ ...mono, fontSize: 15, fontWeight: 500, opacity: 0.75 }}>#{issue.id}</Box>{editing ? (
        <InputBase value={draft.title} onChange={(e) => set('title')(e.target.value)} inputProps={{ 'aria-label': 'Titolo' }}
          sx={{ flex: 1, minWidth: 200, height: 32, px: 1.25, fontSize: 17, fontWeight: 650, color: '#fff', bgcolor: 'rgb(255 255 255 / .1)', borderRadius: '6px',
            border: '1px solid', borderStyle: isDirty('title') ? 'solid' : 'dashed', borderColor: isDirty('title') ? '#fff' : 'rgb(255 255 255 / .45)', '&.Mui-focused': { borderStyle: 'solid', borderColor: '#fff' } }} />
      ) : issue.title}</>}
      status={editing ? <BandEditing /> : null}
      subtitle={<>
        {issue.is_customer_placeholder ? customerLabel : bandLink(customerLabel, () => go(`/customers${buildQuery({ open: issue.customer })}`))}
        {issue.site_name ? <> · {issue.site ? bandLink(issue.site_name, () => go(`/sites${buildQuery({ open: issue.site })}`)) : issue.site_name}</> : null}
        {issue.inventory ? <> · {bandLink(issueInventoryLabel(issue), () => go(inventoryDrawerPath(issue.inventory!, { customer: issue.customer })))}</> : null}
      </>}
      tags={<>
        {/* Le proprietà della issue stanno qui (niente card «Dettagli»): stato, priorità, assegnatario e area si cambiano
            al volo con un clic; scadenza, categoria e ServiceNow da «Modifica», che rende tratteggiate tutte le proprietà. */}
        <BandProp label="Stato" disabled={!canChange} editable={editing} options={statusOptions} onPick={pickStatus}>
          <Box component="span" aria-hidden sx={{ width: 8, height: 8, borderRadius: '50%', border: '1.5px solid currentColor', background: 'linear-gradient(90deg, currentColor 50%, transparent 50%)' }} />
          <b>{STATUS_META[issue.status]?.label ?? issue.status_label}{issue.status === 'waiting' && issue.waiting_reason_label ? ` · ${issue.waiting_reason_label}` : ''}</b>
        </BandProp>
        <BandProp label="Priorità" disabled={!canChange} editable={editing}
          options={['critical', 'high', 'medium', 'low'].map((k) => ({ value: k, label: <IssuePriorityMark priority={k} />, selected: issue.priority === k }))}
          onPick={(val) => void p.onPatch({ priority: val }, 'Priorità aggiornata')}>
          priorità <PriorityBars priority={issue.priority} /><b>{(PRIORITY_META[issue.priority]?.label ?? issue.priority).toLowerCase()}</b>
        </BandProp>
        <BandProp label="Assegnata a" disabled={!canChange} editable={editing} tone={issue.assigned_to ? undefined : 'warning'}
          options={[{ value: '', label: <Box component="span" sx={{ color: 'text.secondary' }}>Nessuno</Box>, selected: !issue.assigned_to }, ...assigneeChoices(p.users, issue.area, issue.assigned_to, issue.assigned_to_full_name || issue.assigned_to_username).map((u) => ({ value: String(u.id), label: u.label, selected: issue.assigned_to === u.id }))]}
          onPick={(val) => void p.onPatch({ assigned_to: val ? Number(val) : null }, 'Assegnatario aggiornato')}>
          {issue.assigned_to ? <>assegnata a <b>{issue.assigned_to_full_name || issue.assigned_to_username}</b></> : <b>non assegnata</b>}
        </BandProp>
        {!issue.assigned_to && canChange && canSelfAssign(p.users, p.meId, issue.area) ? (
          <ButtonBase onClick={() => void p.onPatch({ assigned_to: p.meId! }, 'Assegnata a te')} sx={{ height: 26, px: 1.1, borderRadius: '6px', fontSize: 12, fontWeight: 600, color: '#fff', bgcolor: 'rgb(255 255 255 / .1)', '&:hover': { bgcolor: 'rgb(255 255 255 / .2)' }, '&.Mui-focusVisible': { boxShadow: '0 0 0 2px rgb(255 255 255 / .6)' } }}>Assegna a me</ButtonBase>
        ) : null}
        {v.due_date || editing ? (
          <BandProp label="Scadenza" editable={editing} dirty={isDirty('due_date')} tone={!editing && over ? 'error' : !editing && soon ? 'warning' : undefined}
            panel={editing ? (close) => (
              <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                <InputBase type="date" autoFocus value={draft.due_date} onChange={(e) => set('due_date')(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') close() }} inputProps={{ 'aria-label': 'Scadenza' }}
                  sx={{ height: 32, px: 1, fontSize: 13, border: '1px solid', borderColor: 'archie.borderStrong', borderRadius: '6px' }} />
                {draft.due_date ? <Button size="small" onClick={() => { set('due_date')(''); close() }}>Togli</Button> : null}
              </Box>
            ) : undefined}>
            {!v.due_date ? <b>senza scadenza</b> : !editing && over ? <>scaduta il <b>{fmtIssueDate(v.due_date)}</b> · da {durText(now - due!)}</> : <>scade il <b>{fmtIssueDate(v.due_date)}</b></>}
          </BandProp>
        ) : null}
        <BandProp label="Area" disabled={!canChange} editable={editing}
          options={[{ value: '', label: <Box component="span" sx={{ color: 'text.secondary' }}>Nessuna area</Box>, selected: !issue.area },
            ...(p.areas ?? []).map((a) => ({ value: String(a.id), label: a.label, selected: issue.area === a.id }))]}
          onPick={(val) => pickArea(val ? Number(val) : null)}>
          {issue.area_label ? <>area <b>{issue.area_label}</b></> : <b>nessuna area</b>}
        </BandProp>
        {v.category || editing ? (
          <BandProp label="Categoria" editable={editing} dirty={isDirty('category')}
            options={editing ? [{ value: '', label: 'Nessuna', selected: !draft.category }, ...p.categories.map((c) => ({ value: String(c.id), label: c.label, selected: draft.category === String(c.id) }))] : undefined}
            onPick={set('category')}>
            {v.category ? <>categoria <b>{editing ? p.categories.find((c) => String(c.id) === draft.category)?.label ?? issue.category_label : issue.category_label}</b></> : <b>senza categoria</b>}
          </BandProp>
        ) : null}
        {v.servicenow_id || editing ? (
          <BandProp label="ServiceNow" editable={editing} dirty={isDirty('servicenow_id')}
            onClick={!editing && v.servicenow_id ? () => p.onOpenServiceNow(v.servicenow_id) : undefined}
            panel={editing ? (close) => (
              <InputBase autoFocus value={draft.servicenow_id} placeholder="CS0000000" onChange={(e) => set('servicenow_id')(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') close() }} inputProps={{ 'aria-label': 'Caso ServiceNow' }}
                sx={{ width: '100%', height: 32, px: 1, fontSize: 13, ...mono, border: '1px solid', borderColor: 'archie.borderStrong', borderRadius: '6px' }} />
            ) : undefined}>
            ServiceNow <Box component="b" sx={{ ...mono, textDecoration: editing ? 'none' : 'underline', textDecorationColor: 'rgb(255 255 255 / .35)', textUnderlineOffset: '3px' }}>{v.servicenow_id || '—'}</Box>
          </BandProp>
        ) : null}
        <BandStat n={p.comments.length} one=" commento" many=" commenti" onClick={() => scrollTo('att')} />
        {attCount ? <BandStat n={attCount} one=" allegato" many=" allegati" onClick={() => scrollTo('all')} /> : null}
      </>}
      position={p.position} onPrev={p.onPrev} onNext={p.onNext}
      actions={<>
        {editing || closed || otherArea ? null : resolved
          ? <Button variant="outlined" onClick={() => void p.onPatch({ status: 'in_progress' }, 'Issue riaperta')} sx={bandButtonSx}>Riapri</Button>
          : <Button variant="outlined" startIcon={<CheckIcon sx={{ fontSize: 16 }} />} onClick={() => void p.onPatch({ status: 'resolved', waiting_reason: '' }, 'Issue risolta')} sx={{ ...bandButtonSx, ...bandSolidSx }}>Segna come risolta</Button>}
        <Tooltip title="Altre azioni"><IconButton aria-label="Altre azioni" onClick={(e) => setMenu(e.currentTarget)} sx={{ color: 'rgb(255 255 255 / .85)', '&:hover': { bgcolor: 'rgb(255 255 255 / .14)' } }}><CampoIcon name="more" /></IconButton></Tooltip>
        <Menu anchorEl={menu} open={Boolean(menu)} onClose={() => setMenu(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
          <MenuItem disabled={!canChange || editing} onClick={() => { setMenu(null); setEditing(true) }}><ListItemIcon><CampoIcon name="columns" size={16} /></ListItemIcon>Modifica</MenuItem>
          <MenuItem disabled={!canChange} onClick={() => { setMenu(null); p.onEdit() }}><ListItemIcon><EditIcon fontSize="small" /></ListItemIcon>Tutti i campi…</MenuItem>
          <MenuItem disabled={!canChange} onClick={() => { setMenu(null); p.onLinkInventory() }}><ListItemIcon><CampoIcon name="server" size={16} /></ListItemIcon>{issue.inventory ? 'Cambia inventario collegato' : 'Collega un inventario'}</MenuItem>
          <MenuItem onClick={() => { setMenu(null); void copyToClipboard(issueLink).then(() => toast.success('Link copiato')) }}><ListItemIcon><CampoIcon name="copy" size={16} /></ListItemIcon>Copia il link</MenuItem>
          <MenuItem disabled={closed || otherArea || !hasPerm(PERMS.issues.issue.delete)} onClick={() => { setMenu(null); p.onDelete() }} sx={{ color: 'error.main' }}><ListItemIcon sx={{ color: 'error.main' }}><CampoIcon name="trash" size={16} /></ListItemIcon>Elimina</MenuItem>
        </Menu>
      </>}
      editing={editing} dirtyCount={editing ? changed.length : 0} saving={busy} onSave={() => void save()} onDiscard={stopEditing}>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1fr) 320px' }, gap: 2, alignItems: 'start' }}>
        {/* ── Colonna principale ── */}
        <Box sx={{ display: 'grid', gap: 2, minWidth: 0 }}>
          {otherArea ? <Typography role="note" sx={{ fontSize: 12.5, p: '8px 10px', borderRadius: '8px', bgcolor: 'info.light', color: 'info.main' }}>Issue dell'area {issue.area_label}: puoi solo consultarla.</Typography> : null}
          <NextStepCard wiki={wiki} canEdit={canChange} />
          <RecordSection title="Descrizione" icon="file" headed>
            {editing ? <RecordNotes value={draft.description} onChange={set('description')} dirty={isDirty('description')} placeholder="Cosa succede, da quando, cosa è già stato provato" ariaLabel="Descrizione" />
              : <Typography sx={{ fontSize: 13, lineHeight: 1.55, whiteSpace: 'pre-wrap', color: issue.description ? 'text.primary' : 'text.disabled' }}>{issue.description || 'Nessuna descrizione.'}</Typography>}
          </RecordSection>
          <Box id="iss-all" sx={{ scrollMarginTop: 16 }}>
            <RecordSection icon="folder" headed title={<>Allegati{attCount ? <Box component="span" sx={{ ml: 0.75, fontSize: 12, fontWeight: 400, color: 'text.secondary' }}>{attCount}</Box> : null}</>}>
              <IssueAttachments issueId={issue.id} canEdit={canChange && !editing} onCount={setAttCount} onChanged={p.onActivityChanged} />
            </RecordSection>
          </Box>
          <IssueProcedure wiki={wiki} canEdit={canChange} />
          <Box id="iss-att" sx={{ scrollMarginTop: 16 }}>
            <RecordSection icon="chat" headed title={<>Attività<Box component="span" sx={{ ml: 0.75, fontSize: 12, fontWeight: 400, color: 'text.secondary' }}>{p.comments.length + visibleEvents(p.events).length}</Box></>}>
              <ActivityFeed comments={p.comments} events={p.events} loading={p.commentsLoading} meId={p.meId} />
              {closed ? <RecordEmpty>Issue chiusa: non si commenta più.</RecordEmpty> : otherArea ? null : (
                <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: 1, mt: 2, pt: 2, borderTop: '1px solid', borderColor: 'divider' }}>
                  <InputBase multiline minRows={2} maxRows={6} value={p.newComment} onChange={(e) => p.onNewCommentChange(e.target.value)} disabled={p.sendingComment}
                    onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) p.onSendComment() }}
                    placeholder="Scrivi un commento… (Ctrl+Invio per inviare)" inputProps={{ 'aria-label': 'Scrivi un commento' }}
                    sx={{ flex: 1, px: 1.25, py: 0.75, fontSize: 13, bgcolor: 'background.paper', border: '1px solid', borderColor: 'archie.borderStrong', borderRadius: '8px', '&.Mui-focused': { borderColor: 'primary.main', boxShadow: (t) => t.palette.archie.focusRing } }} />
                  <Button variant="contained" onClick={p.onSendComment} disabled={!p.newComment.trim() || p.sendingComment}>
                    {p.sendingComment ? <CircularProgress size={16} sx={{ color: 'inherit' }} /> : 'Commenta'}
                  </Button>
                </Box>
              )}
            </RecordSection>
          </Box>
        </Box>

        {/* ── Colonna laterale ── */}
        <Box component="aside" aria-label="Issue" sx={{ display: 'grid', gap: 2, minWidth: 0 }}>
          <RecordSection title="Tempo" icon="clock" headed tone={over ? 'error' : undefined} collapsible defaultOpen={false} toggleLabel="le tappe"
            peek={<OpenTimeline issue={issue} events={p.events} />}>
            <Milestones issue={issue} events={p.events} />
          </RecordSection>

          <RecordSection title="Dove intervenire" icon="pin" headed>
            <RecordRows>
              <RecordRow lead={<CampoIcon name="building" size={18} />} title={customerLabel}
                sub={issue.is_customer_placeholder ? 'Cliente non presente in anagrafica' : 'Cliente'}
                end={editing ? <Button size="small" onClick={(e) => { e.stopPropagation(); setCustEl(e.currentTarget) }}>Cambia</Button> : undefined}
                onClick={!editing && !issue.is_customer_placeholder ? () => go(`/customers${buildQuery({ open: issue.customer })}`) : undefined} />
              {editing && !issue.is_customer_placeholder ? (
                <Box sx={{ py: 1 }}>
                  <RecordSelect label="Sito" value={draft.site} onChange={set('site')} dirty={isDirty('site')}
                    options={[{ value: '', label: 'Nessun sito' }, ...sites.map((x) => ({ value: String(x.id), label: x.label }))]} />
                </Box>
              ) : issue.site_name ? (
                <RecordRow lead={<CampoIcon name="pin" size={18} />} title={issue.site_name} sub="Sito" onClick={issue.site ? () => go(`/sites${buildQuery({ open: issue.site })}`) : undefined} />
              ) : null}
              {!editing && issue.site ? <SiteReferent siteId={issue.site} /> : null}
              {issue.inventory ? (<>
                <RecordRow lead={<CampoIcon name="server" size={18} />} title={issueInventoryLabel(issue)} sub={<>Inventario{issue.inventory_hostname ? <> · <Box component="span" sx={mono}>{issue.inventory_hostname}</Box></> : null}{issue.inventory_serial_number ? <> · S/N <Box component="span" sx={mono}>{issue.inventory_serial_number}</Box></> : null}{issue.inventory_knumber ? <> · <Box component="span" sx={mono}>{issue.inventory_knumber}</Box></> : null}</>}
                  onClick={() => go(inventoryDrawerPath(issue.inventory!, { customer: issue.customer }))} />
                {!editing ? <InventoryCredentials inventoryId={issue.inventory} /> : null}
              </>) : (
                <RecordRow lead={<CampoIcon name="server" size={18} />} title={<Box component="span" sx={{ color: 'text.secondary', fontWeight: 500 }}>Nessun inventario collegato</Box>}
                  end={canChange ? <Button size="small" onClick={(e) => { e.stopPropagation(); p.onLinkInventory() }}>Collega</Button> : undefined} />
              )}
            </RecordRows>
            <Popover open={Boolean(custEl)} anchorEl={custEl} onClose={() => setCustEl(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }} slotProps={{ paper: { sx: { width: 320, p: 1 } } }}>
              <CustomerPicker current={issue.is_customer_placeholder ? null : issue.customer} onPick={(c) => {
                setCustEl(null)
                if (c.id === issue.customer && !issue.is_customer_placeholder) return
                void p.onPatch({ customer: c.id, customer_placeholder: '', site: null, inventory: null }, issue.inventory ? 'Cliente aggiornato, sito e inventario scollegati' : 'Cliente aggiornato')
              }} />
            </Popover>
          </RecordSection>

          <Typography sx={{ px: 0.5, fontSize: 11, color: 'text.disabled' }}>
            Creata da {issue.created_by_full_name || issue.created_by_username} il {fmtIssueDateTime(issue.created_at)} · aggiornata il {fmtIssueDateTime(issue.updated_at)}
          </Typography>
        </Box>
      </Box>
    </RecordModal>
  )
}

/** Eventi da mostrare: senza quelli che ripetono un commento o non cambiano nulla. */
function visibleEvents(events?: IssueEvent[] | null) {
  return (events ?? []).filter((e) => {
    if (e.action !== 'update') return true
    const keys = Object.keys(e.changes ?? {}).filter((k) => k !== 'updated_at')
    return keys.length > 0 && !keys.every((k) => k === 'comment_added')
  })
}

type FeedItem = { kind: 'cm'; at: string; c: IssueComment } | { kind: 'ev'; at: string; e: IssueEvent }

/** Cronologia: commenti e modifiche insieme, con filtro (DESIGN.md › Detail card › Attività). */
function ActivityFeed({ comments, events, loading, meId }: { comments: IssueComment[]; events?: IssueEvent[] | null; loading: boolean; meId?: number }) {
  const [filter, setFilter] = React.useState<'all' | 'cm' | 'ev'>('all')
  const items: FeedItem[] = [
    ...comments.map((c) => ({ kind: 'cm' as const, at: c.created_at, c })),
    ...visibleEvents(events).map((e) => ({ kind: 'ev' as const, at: e.created_at, e })),
  ].sort((a, b) => a.at.localeCompare(b.at))
  const evCount = visibleEvents(events).length
  const shown = items.filter((i) => filter === 'all' || i.kind === filter)
  if (loading) return <RecordLoader />
  return (
    <Box sx={{ display: 'grid', gap: 1.5 }}>
      {events ? (
        <Box role="group" aria-label="Filtra attività" sx={{ display: 'inline-flex', justifySelf: 'start', gap: '2px', p: '2px', border: '1px solid', borderColor: 'divider', borderRadius: '7px', bgcolor: 'archie.surface2' }}>
          {([['all', 'Tutto', items.length], ['cm', 'Commenti', comments.length], ['ev', 'Modifiche', evCount]] as const).map(([k, l, n]) => (
            <Button key={k} size="small" aria-pressed={filter === k} onClick={() => setFilter(k)} sx={{
              minHeight: 26, px: 1.25, gap: 0.75, color: filter === k ? 'text.primary' : 'text.secondary',
              bgcolor: filter === k ? 'background.paper' : 'transparent', boxShadow: filter === k ? (t) => `0 1px 2px rgb(0 0 0 / .08), 0 0 0 1px ${t.palette.divider}` : 'none',
              '&:hover': { bgcolor: filter === k ? 'background.paper' : 'transparent' },
            }}>{l} <Box component="span" sx={{ fontSize: 11 }}>{n}</Box></Button>
          ))}
        </Box>
      ) : null}
      {shown.length === 0 ? (
        <Box sx={{ py: 5, textAlign: 'center', color: 'text.secondary' }}>
          <ChatBubbleOutlineIcon sx={{ fontSize: 28, color: 'text.disabled', mb: 1 }} />
          <Typography sx={{ fontSize: 13 }}>{filter === 'ev' ? 'Nessuna modifica registrata.' : 'Nessun commento. Scrivi il primo qui sotto.'}</Typography>
        </Box>
      ) : shown.map((it) => it.kind === 'cm' ? (() => {
        // A chat: i miei commenti a destra su campo sterile, quelli degli altri a sinistra.
        const mine = meId != null && it.c.author === meId
        return (
          <Box key={`c${it.c.id}`} data-mine={mine || undefined} sx={{ display: 'grid', gridTemplateColumns: mine ? '1fr 24px' : '24px 1fr', gap: 1, alignItems: 'start' }}>
            <Avatar sx={{ order: mine ? 2 : 0, width: 24, height: 24, fontSize: 9, fontWeight: 700, bgcolor: mine ? 'primary.main' : 'archie.field', color: mine ? 'primary.contrastText' : 'primary.main' }}>{issueAuthorInitials(it.c)}</Avatar>
            <Box sx={{ justifySelf: mine ? 'end' : 'start', maxWidth: { xs: '100%', sm: '85%' }, minWidth: 0, bgcolor: mine ? 'archie.field' : 'archie.surface2', border: '1px solid', borderColor: mine ? 'transparent' : 'divider', borderRadius: mine ? '10px 4px 10px 10px' : '4px 10px 10px 10px', px: 1.25, py: 1 }}>
              <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1.5, mb: 0.25 }}>
                <Typography sx={{ fontSize: 12, fontWeight: 600 }}>{mine ? 'Tu' : issueAuthorName(it.c)}</Typography>
                <Typography sx={{ ml: 'auto', fontSize: 11, color: 'text.secondary', whiteSpace: 'nowrap' }}>{fmtIssueDateTime(it.c.created_at)}</Typography>
              </Box>
              <Typography sx={{ fontSize: 13, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>{it.c.body}</Typography>
            </Box>
          </Box>
        )
      })() : (
        <Box key={`e${it.e.id}`} sx={{ display: 'grid', gridTemplateColumns: '24px 1fr auto', gap: 1, alignItems: 'center', fontSize: 12, color: 'text.secondary', '& b': { color: 'text.primary', fontWeight: 600 } }}>
          <Box sx={{ width: 22, height: 22, ml: '1px', borderRadius: '50%', bgcolor: 'archie.neutralBg', display: 'grid', placeItems: 'center', '& svg': { fontSize: 13 } }}>
            {it.e.action === 'create' ? <AddIcon /> : <EditIcon />}
          </Box>
          <span><b>{it.e.actor_username || 'Sistema'}</b> {describeEvent(it.e)}</span>
          <Box component="time" sx={{ fontSize: 11, whiteSpace: 'nowrap' }}>{fmtIssueDateTime(it.e.created_at)}</Box>
        </Box>
      ))}
    </Box>
  )
}

type Opt = { id: number; label: string }

function useCustomerSites(customerId: number | null) {
  const [sites, setSites] = React.useState<Opt[]>([])
  React.useEffect(() => {
    if (!customerId) { setSites([]); return }
    let alive = true
    fetchAll<Record<string, unknown>>('/sites/', { customer: customerId, ordering: 'name' }).then((list) => {
      if (alive) setSites(list.map((x) => ({ id: Number(x.id), label: String(x.display_name || x.name || x.id) })))
    }).catch(() => { if (alive) setSites([]) })
    return () => { alive = false }
  }, [customerId])
  return sites
}

/** Ricerca cliente in anagrafica (per il cambio cliente dal pannello). */
function CustomerPicker({ current, onPick }: { current: number | null; onPick: (c: Opt) => void }) {
  const [q, setQ] = React.useState('')
  const [list, setList] = React.useState<Opt[]>([])
  const [loading, setLoading] = React.useState(false)
  const [active, setActive] = React.useState(0)
  React.useEffect(() => {
    let alive = true
    setLoading(true)
    const t = window.setTimeout(() => {
      api.get('/customers/', { params: { search: q || undefined, page_size: 20, ordering: 'name' } }).then((r) => {
        const d = r.data as { results?: Record<string, unknown>[] } | Record<string, unknown>[]
        const rows = Array.isArray(d) ? d : d.results ?? []
        if (alive) { setList(rows.map((x) => ({ id: Number(x.id), label: String(x.display_name || x.name || x.id) }))); setActive(0) }
      }).catch(() => {}).finally(() => { if (alive) setLoading(false) })
    }, 250)
    return () => { alive = false; window.clearTimeout(t) }
  }, [q])
  return (
    <Box>
      <InputBase autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cerca cliente…" inputProps={{ 'aria-label': 'Cerca cliente' }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, list.length - 1)) }
          if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)) }
          if (e.key === 'Enter' && list[active]) { e.preventDefault(); onPick(list[active]) }
        }}
        sx={{ width: '100%', height: 32, px: 1, mb: 0.5, fontSize: 13, border: '1px solid', borderColor: 'divider', borderRadius: '6px', '&.Mui-focused': { borderColor: 'primary.main' } }} />
      <Box role="listbox" sx={{ maxHeight: 260, overflowY: 'auto', display: 'grid' }}>
        {list.map((c, i) => (
          <Box key={c.id} role="option" aria-selected={c.id === current} onMouseEnter={() => setActive(i)} onClick={() => onPick(c)}
            sx={{ display: 'flex', alignItems: 'center', height: 30, px: 1, borderRadius: '5px', fontSize: 13, cursor: 'pointer',
              bgcolor: i === active ? 'archie.surface2' : 'transparent', fontWeight: c.id === current ? 600 : 400 }}>
            {c.label}
            {c.id === current ? <CheckIcon sx={{ ml: 'auto', fontSize: 15, color: 'primary.main' }} /> : null}
          </Box>
        ))}
        {!list.length ? <Box sx={{ p: 1, fontSize: 12, color: 'text.secondary' }}>{loading ? 'Ricerca…' : 'Nessun cliente trovato'}</Box> : null}
      </Box>
    </Box>
  )
}
