import { useWaitingReasonMeta } from '../settings/publicSettings'
import * as React from 'react'
import { Box, Button, ButtonBase, CircularProgress, IconButton, ListItemIcon, Menu, MenuItem, Tooltip, Typography } from '@mui/material'
import CheckIcon from '@mui/icons-material/Check'
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded'
import { copyToClipboard } from '@shared/utils/clipboard'
import { buildQuery } from '@shared/utils/nav'
import { useToast } from '@shared/ui/toast'
import {
  BandAction, BandChip, BandDatePanel, BandEditing, BandProp, BandStat, BandTitleInput, ChatComment, CommentComposer, FeedEvent, FeedFilterTabs, Milestones, TimeBar,
  durText, firstTakeover, useFeed, type Milestone, CampoIcon, PriorityBars, RecordEmpty, RecordLoader, RecordModal, RecordNotes, RecordSection,
  bandButtonSx, bandSolidSx, recordMono as mono, useList, useRecordDraft, FileTiles,
} from '../../ui/campo'
import { IssuePriorityMark } from '../issues/IssueBadges'
import { TaskStatusBadge, daysTo, ddmmyyyy, isOpenTask } from './taskUi'
import {
  STATUS_META, STATUS_ORDER, fmtTaskDateTime, formatBytes, personInitials,
  type AreaTaskComment, type AreaTaskRow, type AreaUser, type TaskPriority, type TaskStatus,
} from './types'

/*
 * Finestra del task di area (DESIGN.md › Record window, anteprima design-previews/task-base.html), sullo schema
 * della issue: le proprietà stanno nella testata (stato con il motivo dell'attesa, priorità e assegnatario al volo,
 * scadenza da «Modifica»; l'area resta fissa), il codice in filigrana, l'azione principale che segue il ciclo
 * (Inizia, Completa, Riprendi, Riapri). Al centro descrizione, allegati da Drive e attività (commenti a chat e
 * modifiche); a lato il tempo con le tappe e «Trasforma in issue». Chi non è dell'area lo vede in sola lettura.
 */

export type AreaTaskPatch = Partial<Pick<AreaTaskRow, 'status' | 'waiting_reason' | 'priority' | 'assigned_to' | 'due_date' | 'description' | 'title'>>

type Props = {
  task: AreaTaskRow
  meId: number | null
  users: AreaUser[]
  /** Al primo render scorre ai commenti (aperto dal contatore dei commenti). */
  focusComments?: boolean
  comments: AreaTaskComment[]
  commentsLoading: boolean
  newComment: string
  sendingComment: boolean
  onNewCommentChange: (v: string) => void
  onSendComment: () => void
  canLinkFiles: boolean
  unlinkingId: number | null
  onLinkFiles: () => void
  onUnlinkFile: (id: number) => void
  canConvert: boolean
  onConvert: () => void
  onOpenIssue: (id: number) => void
  onPatch: (patch: AreaTaskPatch, label: string) => Promise<void> | void
  onEdit: () => void
  onDelete: () => void
  onClose: () => void
  position?: string
  onPrev?: () => void
  onNext?: () => void
}

type AuditEvent = { id: number; action: string; actor_username?: string | null; created_at: string; changes?: Record<string, { from?: unknown; to?: unknown } | [unknown, unknown]> | null }
const FIELD: Record<string, string> = { title: 'il titolo', description: 'la descrizione', status: 'lo stato', priority: 'la priorità', due_date: 'la scadenza', assigned_to: "l'assegnatario", drive_files: 'gli allegati', converted_to_issue: 'la issue collegata' }
const PRIO_LABEL: Record<TaskPriority, string> = { critical: 'Critica', high: 'Alta', medium: 'Media', low: 'Bassa' }
const valOf = (k: string, v: unknown) => (v == null || v === '' ? '—' : k === 'status' ? STATUS_META[v as TaskStatus]?.label ?? String(v) : k === 'priority' ? PRIO_LABEL[v as TaskPriority] ?? String(v) : typeof v === 'object' ? '…' : String(v))
function describe(e: AuditEvent): React.ReactNode {
  if (e.action === 'create') return 'ha creato il task'
  if (e.action === 'delete') return 'ha eliminato il task'
  if (e.action === 'restore') return 'ha ripristinato il task'
  const ch = Object.entries(e.changes ?? {}).filter(([k]) => k !== 'updated_at')
  if (!ch.length) return 'ha modificato il task'
  return ch.map(([k, v], i) => {
    const [from, to] = Array.isArray(v) ? v : [v?.from, v?.to]
    return <React.Fragment key={k}>{i ? '; ' : ''}ha cambiato {FIELD[k] ?? k}{['description', 'drive_files', 'assigned_to'].includes(k) ? null : <> da <b>{valOf(k, from)}</b> a <b>{valOf(k, to)}</b></>}</React.Fragment>
  })
}

/** Da quanto è aperto e quanto manca alla scadenza (come nella issue). */
function TaskTimeline({ task }: { task: AreaTaskRow }) {
  const open = isOpenTask(task)
  const left = task.due_date ? daysTo(task.due_date) : null
  const over = open && left != null && left < 0
  const badge = !open ? `Completato il ${ddmmyyyy(task.completed_at)}` : left == null ? 'Senza scadenza'
    : over ? `Scaduto da ${-left} ${left === -1 ? 'giorno' : 'giorni'}` : left === 0 ? 'Scade oggi' : `Scade tra ${left} ${left === 1 ? 'giorno' : 'giorni'}`
  return (
    <TimeBar ariaLabel="Tempo dalla creazione" head={open ? 'Aperto da' : 'Chiuso in'} badge={badge}
      tone={over ? 'error' : open && left != null && left <= 1 ? 'warning' : null}
      start={new Date(task.created_at).getTime()} end={task.completed_at && !open ? new Date(task.completed_at).getTime() : null}
      due={task.due_date ? new Date(task.due_date + 'T18:00:00').getTime() : null}
      footStart={`Creato ${ddmmyyyy(task.created_at)}`} footEnd={task.due_date ? `Scadenza ${ddmmyyyy(task.due_date)}` : ''} />
  )
}

/** Tappe del task (creato, preso in carico, scadenza, completato o oggi): si aprono dalla freccia di «Tempo». */
function TaskMilestones({ task, events }: { task: AreaTaskRow; events: AuditEvent[] | null }) {
  const [now] = React.useState(() => Date.now())
  const opened = new Date(task.created_at).getTime()
  const items: Milestone[] = [{ at: opened, title: 'Creato', sub: `${fmtTaskDateTime(task.created_at)}${task.created_by_name ? ` · da ${task.created_by_name}` : ''}` }]
  const take = firstTakeover(events, 'in_corso')
  if (take) {
    const at = new Date(take.created_at).getTime()
    items.push({ at, title: 'Preso in carico', sub: `${fmtTaskDateTime(take.created_at)} · dopo ${durText(at - opened)}${take.actor_username ? ` · ${take.actor_username}` : ''}` })
  }
  const open = isOpenTask(task)
  if (task.due_date) {
    const due = new Date(`${task.due_date}T18:00:00`).getTime()
    const over = open && now > due
    items.push({ at: due, title: over ? 'Scadenza superata' : 'Scadenza', tone: over ? 'error' : undefined,
      sub: `${ddmmyyyy(task.due_date)}${over ? ` · ${durText(now - due)} fa` : open && due > now ? ` · fra ${durText(due - now)}` : ''}` })
  }
  const doneAt = task.completed_at && !open ? new Date(task.completed_at).getTime() : null
  if (doneAt != null) items.push({ at: doneAt, title: 'Completato', tone: 'success', sub: `${fmtTaskDateTime(task.completed_at!)} · dopo ${durText(doneAt - opened)}` })
  else items.push({ at: now, title: 'Oggi', tone: 'now', sub: `aperto da ${durText(now - opened)}` })
  return <Milestones items={items} />
}

type Draft = { title: string; description: string; due_date: string }
const toDraft = (t: AreaTaskRow): Draft => ({ title: t.title ?? '', description: t.description ?? '', due_date: t.due_date ?? '' })

export default function AreaTaskDetailCard(p: Props) {
  // Motivi dell'attesa dall'elenco delle Impostazioni di Archie (spec 2026-11-23).
  const WAITING_REASON_META = useWaitingReasonMeta()
  const t = p.task
  const toast = useToast()
  const edit = t.can_edit
  const open = isOpenTask(t)
  const issueId = t.converted_to_issue
  // Issue nel cestino: non si apre più, il task si può convertire di nuovo.
  const issueTrashed = Boolean(issueId && t.converted_to_issue_deleted)
  const canAct = edit && !issueId
  const users = t.assigned_to != null && !p.users.some((u) => u.id === t.assigned_to)
    ? [{ id: t.assigned_to, label: t.assigned_to_name ?? String(t.assigned_to) }, ...p.users] : p.users

  // ── Modifica ────────────────────────────────────────────────────
  const [editing, setEditing] = React.useState(false)
  const { draft, changed, set, isDirty, reset } = useRecordDraft<Draft>(t, () => toDraft(t))
  const v = editing ? draft : toDraft(t)
  const [busy, setBusy] = React.useState(false)
  const save = async () => {
    if (!draft.title.trim()) { toast.error('Il titolo è obbligatorio.'); return }
    const value: Record<keyof Draft, unknown> = { title: draft.title.trim(), description: draft.description.trim(), due_date: draft.due_date || null }
    setBusy(true)
    try { await p.onPatch(Object.fromEntries(changed.map((k) => [k, value[k]])) as AreaTaskPatch, 'Task aggiornato'); setEditing(false) } finally { setBusy(false) }
  }
  const [menu, setMenu] = React.useState<HTMLElement | null>(null)
  React.useEffect(() => { setMenu(null); setEditing(false) }, [t.id])
  React.useEffect(() => {
    if (!p.focusComments) return
    const id = window.setTimeout(() => document.getElementById('task-att')?.scrollIntoView({ block: 'start' }), 250)
    return () => window.clearTimeout(id)
  }, [t.id, p.focusComments])

  // ── Attività: commenti e modifiche insieme ──────────────────────
  const events = useList<AuditEvent>('/audit-events/', { app_label: 'core', model: 'areatask', object_id: String(t.id), ordering: 'created_at', page_size: 200 }, t.updated_at)
  const visible = (events ?? []).filter((e) => e.action !== 'update' || Object.keys(e.changes ?? {}).some((k) => k !== 'updated_at'))
  const feed = useFeed(p.comments, visible, t.id)

  // ── Testata ─────────────────────────────────────────────────────
  const left = t.due_date ? daysTo(t.due_date) : null
  const late = open && left != null && left < 0
  const soon = open && left != null && left >= 0 && left <= 1
  const scrollTo = (id: string) => document.getElementById(`task-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  // ── Al volo: stato (con il motivo dell'attesa), priorità, assegnatario ──
  const statusOptions = [
    ...STATUS_ORDER.filter((s) => s !== 'in_attesa').map((s) => ({ value: s, label: <TaskStatusBadge status={s} />, selected: t.status === s })),
    // «In attesa» si sceglie insieme al motivo, come nelle Issue.
    ...Object.entries(WAITING_REASON_META).map(([k, m]) => ({ value: `waiting:${k}`, label: <><TaskStatusBadge status="in_attesa" /><Box component="span" sx={{ fontSize: 12, color: 'text.secondary' }}>{m.label}</Box></>, selected: t.status === 'in_attesa' && t.waiting_reason === k })),
  ]
  const pickStatus = (val: string) => void (val.startsWith('waiting:')
    ? p.onPatch({ status: 'in_attesa', waiting_reason: val.slice(8) }, `In attesa di ${WAITING_REASON_META[val.slice(8)]?.label ?? ''}`)
    : p.onPatch({ status: val as TaskStatus }, `Stato: ${STATUS_META[val as TaskStatus].label}`))
  const primary = !canAct || editing ? null
    : t.status === 'da_fare' ? <Button variant="outlined" startIcon={<PlayArrowRoundedIcon />} onClick={() => void p.onPatch({ status: 'in_corso' }, 'Stato: In corso')} sx={{ ...bandButtonSx, ...bandSolidSx }}>Inizia</Button>
      : t.status === 'in_corso' ? <Button variant="outlined" startIcon={<CheckIcon sx={{ fontSize: 16 }} />} onClick={() => void p.onPatch({ status: 'completato' }, 'Task completato')} sx={{ ...bandButtonSx, ...bandSolidSx }}>Completa</Button>
        : t.status === 'in_attesa' ? <Button variant="outlined" startIcon={<PlayArrowRoundedIcon />} onClick={() => void p.onPatch({ status: 'in_corso' }, 'Stato: In corso')} sx={{ ...bandButtonSx, ...bandSolidSx }}>Riprendi</Button>
          : <Button variant="outlined" onClick={() => void p.onPatch({ status: 'in_corso' }, 'Task riaperto')} sx={bandButtonSx}>Riapri</Button>
  const files = t.drive_files_detail
  const link = `${window.location.origin}/tasks${buildQuery({ open: t.id })}`
  return (
    <RecordModal open onClose={p.onClose} ariaLabel={`Task ${t.id}`} compact
      watermark={`T-${t.id}`}
      title={<><Box component="span" sx={{ ...mono, fontSize: 15, fontWeight: 500, opacity: 0.75 }}>T-{t.id}</Box>{editing ? (
        <BandTitleInput value={draft.title} onChange={set('title')} dirty={isDirty('title')} />
      ) : t.title}</>}
      status={<>
        {!edit ? <BandChip><CampoIcon name="lock" size={11} />Sola lettura</BandChip> : null}
        {editing ? <BandEditing /> : null}
      </>}
      subtitle={<>Area <Box component="b" sx={{ fontWeight: 600 }}>{t.area_label}</Box> · creato{t.created_by_name ? ` da ${t.created_by_name}` : ''} il {ddmmyyyy(t.created_at)}</>}
      tags={<>
        {/* Le proprietà del task stanno qui (niente card «Dettagli»): stato, priorità e assegnatario al volo con un clic,
            la scadenza da «Modifica», che rende tratteggiate tutte le proprietà. L'area non si cambia. */}
        <BandProp label="Stato" disabled={!canAct} editable={editing} options={statusOptions} onPick={pickStatus}>
          <Box component="span" aria-hidden sx={{ width: 8, height: 8, borderRadius: '50%', border: '1.5px solid currentColor', background: 'linear-gradient(90deg, currentColor 50%, transparent 50%)' }} />
          <b>{STATUS_META[t.status].label}{t.status === 'in_attesa' && t.waiting_reason_label ? ` · ${t.waiting_reason_label}` : ''}</b>
        </BandProp>
        <BandProp label="Priorità" disabled={!canAct} editable={editing}
          options={(['critical', 'high', 'medium', 'low'] as TaskPriority[]).map((k) => ({ value: k, label: <IssuePriorityMark priority={k} />, selected: t.priority === k }))}
          onPick={(val) => void p.onPatch({ priority: val as TaskPriority }, 'Priorità aggiornata')}>
          priorità <PriorityBars priority={t.priority} /><b>{PRIO_LABEL[t.priority].toLowerCase()}</b>
        </BandProp>
        <BandProp label="Assegnato a" disabled={!canAct} editable={editing} tone={!t.assigned_to && open ? 'warning' : undefined}
          options={[{ value: '', label: <Box component="span" sx={{ color: 'text.secondary' }}>Nessuno</Box>, selected: !t.assigned_to }, ...users.map((u) => ({ value: String(u.id), label: u.label, selected: t.assigned_to === u.id }))]}
          onPick={(val) => void p.onPatch({ assigned_to: val ? Number(val) : null }, 'Assegnatario aggiornato')}>
          {t.assigned_to_name ? <>assegnato a <b>{t.assigned_to_name}</b></> : <b>da assegnare</b>}
        </BandProp>
        {!t.assigned_to && canAct && open && p.meId != null && !editing ? (
          <BandAction onClick={() => void p.onPatch({ assigned_to: p.meId }, 'Assegnato a te')}>Assegna a me</BandAction>
        ) : null}
        {v.due_date || editing ? (
          <BandProp label="Scadenza" editable={editing} dirty={isDirty('due_date')} tone={!editing && late ? 'error' : !editing && soon ? 'warning' : undefined}
            panel={editing ? (close) => <BandDatePanel value={draft.due_date} onChange={set('due_date')} close={close} /> : undefined}>
            {!v.due_date ? <b>senza scadenza</b> : !editing && late ? <>scaduto il <b>{ddmmyyyy(v.due_date)}</b> · da {-left!} {left === -1 ? 'giorno' : 'giorni'}</> : <>scade il <b>{ddmmyyyy(v.due_date)}</b></>}
          </BandProp>
        ) : null}
        <BandProp label="Area" disabled>area <b>{t.area_label}</b></BandProp>
        <BandStat n={p.comments.length} one=" commento" many=" commenti" onClick={() => scrollTo('att')} />
        <BandStat n={files.length} one=" allegato" many=" allegati" onClick={() => scrollTo('file')} />
      </>}
      position={p.position} onPrev={p.onPrev} onNext={p.onNext}
      actions={<>
        {primary}
        <Tooltip title="Altre azioni"><IconButton aria-label="Altre azioni" onClick={(e) => setMenu(e.currentTarget)} sx={{ color: 'rgb(255 255 255 / .85)', '&:hover': { bgcolor: 'rgb(255 255 255 / .14)' } }}><CampoIcon name="more" /></IconButton></Tooltip>
        <Menu anchorEl={menu} open={Boolean(menu)} onClose={() => setMenu(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
          <MenuItem disabled={!canAct || editing} onClick={() => { setMenu(null); setEditing(true) }}><ListItemIcon><CampoIcon name="columns" size={16} /></ListItemIcon>Modifica</MenuItem>
          <MenuItem disabled={!canAct} onClick={() => { setMenu(null); p.onEdit() }}><ListItemIcon><CampoIcon name="filter" size={16} /></ListItemIcon>Tutti i campi…</MenuItem>
          {t.status === 'in_corso' && canAct ? Object.entries(WAITING_REASON_META).map(([k, m]) => (
            <MenuItem key={k} onClick={() => { setMenu(null); void p.onPatch({ status: 'in_attesa', waiting_reason: k }, `In attesa di ${m.label}`) }}><ListItemIcon><CampoIcon name="clock" size={16} /></ListItemIcon>In attesa di {m.label}</MenuItem>
          )) : null}
          {p.canLinkFiles && canAct ? <MenuItem onClick={() => { setMenu(null); p.onLinkFiles() }}><ListItemIcon><CampoIcon name="folder" size={16} /></ListItemIcon>Collega file da Drive</MenuItem> : null}
          {issueId && !issueTrashed ? <MenuItem onClick={() => { setMenu(null); p.onOpenIssue(issueId) }}><ListItemIcon><CampoIcon name="alert" size={16} /></ListItemIcon>Apri la issue #{issueId}</MenuItem>
            : p.canConvert && (open || issueTrashed) ? <MenuItem onClick={() => { setMenu(null); p.onConvert() }}><ListItemIcon><CampoIcon name="alert" size={16} /></ListItemIcon>Trasforma in issue</MenuItem> : null}
          <MenuItem onClick={() => { setMenu(null); void copyToClipboard(link).then(() => toast.success('Link copiato')) }}><ListItemIcon><CampoIcon name="copy" size={16} /></ListItemIcon>Copia il link</MenuItem>
          <MenuItem disabled={!edit} onClick={() => { setMenu(null); p.onDelete() }} sx={{ color: 'error.main' }}><ListItemIcon sx={{ color: 'error.main' }}><CampoIcon name="trash" size={16} /></ListItemIcon>Elimina</MenuItem>
        </Menu>
      </>}
      editing={editing} dirtyCount={editing ? changed.length : 0} saving={busy} onSave={() => void save()} onDiscard={() => { reset(); setEditing(false) }}>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1fr) 320px' }, gap: 2, alignItems: 'start' }}>
        {/* ── Colonna principale ── */}
        <Box sx={{ display: 'grid', gap: 2, minWidth: 0 }}>
          {issueId ? (
            <Box role="status" sx={{ display: 'flex', alignItems: 'center', gap: 1.25, p: '10px 12px', borderRadius: '10px', border: '1px solid', borderColor: 'info.main', bgcolor: 'info.light' }}>
              <Box sx={{ color: 'info.main', display: 'inline-flex', flex: 'none' }}><CampoIcon name="alert" size={16} /></Box>
              {issueTrashed ? (
                <Typography sx={{ fontSize: 13, flex: 1, minWidth: 0 }}>La <b>issue #{issueId}</b> è nel cestino: puoi trasformare di nuovo il task in una issue.</Typography>
              ) : (
                <>
                  <Typography sx={{ fontSize: 13, flex: 1, minWidth: 0 }}>Trasformato nella <b>issue #{issueId}</b>{t.converted_to_issue_title ? <> · {t.converted_to_issue_title}</> : null}: il lavoro continua lì.</Typography>
                  <Button size="small" variant="outlined" onClick={() => p.onOpenIssue(issueId)}>Apri la issue</Button>
                </>
              )}
            </Box>
          ) : null}

          <RecordSection icon="file" title="Descrizione">
            {editing ? <RecordNotes value={draft.description} onChange={set('description')} dirty={isDirty('description')} placeholder="Il contesto per chi prende il task" ariaLabel="Descrizione" />
              : <Typography sx={{ fontSize: 13, lineHeight: 1.55, whiteSpace: 'pre-wrap', color: t.description ? 'text.primary' : 'text.disabled' }}>{t.description || 'Nessuna descrizione.'}</Typography>}
          </RecordSection>

          <Box id="task-file" sx={{ scrollMarginTop: 16 }}>
            <RecordSection icon="folder" title={<>Allegati<Box component="span" sx={{ ml: 0.75, fontSize: 12, fontWeight: 400, color: 'text.secondary' }}>{files.length}</Box></>}
              end={p.canLinkFiles && canAct ? <Button size="small" onClick={p.onLinkFiles}>+ Collega da Drive</Button> : undefined}>
              {files.length ? (
                <FileTiles ariaLabel="File collegati" items={files.map((f) => ({
                  key: f.id, name: f.name, url: `/api/drive-files/${f.id}/download/`, meta: `${formatBytes(f.size)} · in Drive`,
                  extra: canAct ? (
                    <Tooltip title="Scollega dal task (il file resta in Drive)">
                      <span><IconButton size="small" aria-label={`Scollega ${f.name}`} disabled={p.unlinkingId !== null} onClick={() => p.onUnlinkFile(f.id)}>
                        {p.unlinkingId === f.id ? <CircularProgress size={14} /> : <CampoIcon name="x" size={15} />}
                      </IconButton></span>
                    </Tooltip>
                  ) : undefined,
                }))} />
              ) : <RecordEmpty>Nessun file collegato.</RecordEmpty>}
              <Typography sx={{ display: 'flex', gap: 0.75, alignItems: 'center', mt: 1, fontSize: 11, color: 'text.disabled' }}><CampoIcon name="folder" size={12} />I file restano nella loro cartella di Drive: il task ne tiene solo il collegamento.</Typography>
            </RecordSection>
          </Box>

          <Box id="task-att" sx={{ scrollMarginTop: 16 }}>
            <RecordSection icon="chat" title={<>Attività<Box component="span" sx={{ ml: 0.75, fontSize: 12, fontWeight: 400, color: 'text.secondary' }}>{feed.counts.all}</Box></>}
              end={<FeedFilterTabs value={feed.filter} onChange={feed.setFilter} counts={feed.counts} />}>
              {p.commentsLoading || events === null ? <RecordLoader /> : feed.shown.length ? (
                <Box sx={{ display: 'grid', gap: 1.5 }}>
                  {feed.shown.map((it) => it.kind === 'cm' ? (
                    <ChatComment key={`c${it.c.id}`} mine={p.meId != null && it.c.author === p.meId} initials={personInitials(it.c.author_name)} name={it.c.author_name} at={fmtTaskDateTime(it.c.created_at)} body={it.c.body} />
                  ) : (
                    <FeedEvent key={`e${it.e.id}`} actor={it.e.actor_username} at={fmtTaskDateTime(it.e.created_at)}>{describe(it.e)}</FeedEvent>
                  ))}
                </Box>
              ) : <RecordEmpty>{feed.filter === 'ev' ? 'Nessuna modifica registrata.' : canAct ? 'Nessun commento. Scrivi il primo qui sotto.' : 'Nessun commento.'}</RecordEmpty>}
              {canAct ? <CommentComposer value={p.newComment} onChange={p.onNewCommentChange} onSend={p.onSendComment} sending={p.sendingComment} /> : null}
            </RecordSection>
          </Box>
        </Box>

        {/* ── Colonna laterale ── */}
        <Box component="aside" aria-label="Task" sx={{ display: 'grid', gap: 2, minWidth: 0 }}>
          <RecordSection icon="clock" title="Tempo" tone={late ? 'error' : undefined} collapsible defaultOpen={false} toggleLabel="le tappe" peek={<TaskTimeline task={t} />}>
            <TaskMilestones task={t} events={events} />
          </RecordSection>

          {(open || issueTrashed) && p.canConvert ? (
            <ButtonBase onClick={p.onConvert} aria-label="Trasforma in issue: serve un intervento su un cliente" sx={{
              display: 'grid', gridTemplateColumns: '28px minmax(0,1fr)', gap: 1.25, alignItems: 'center', p: '12px 14px', borderRadius: '10px', border: '1px dashed', borderColor: 'archie.borderStrong',
              bgcolor: 'background.paper', textAlign: 'left', justifyContent: 'stretch', '&:hover': { bgcolor: 'archie.surface2', borderColor: 'primary.main' }, '&.Mui-focusVisible': { boxShadow: (th) => th.palette.archie.focusRing },
            }}>
              <Box sx={{ width: 28, height: 28, borderRadius: '7px', display: 'grid', placeItems: 'center', bgcolor: 'archie.field', color: 'primary.main' }}><CampoIcon name="alert" size={15} /></Box>
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontSize: 13, fontWeight: 600 }}>Serve un intervento su un cliente?</Typography>
                <Typography sx={{ fontSize: 12, color: 'text.secondary', lineHeight: 1.4 }}>Trasforma il task in issue: eredita titolo, priorità e commenti, il task si chiude.</Typography>
              </Box>
            </ButtonBase>
          ) : null}
        </Box>
      </Box>
    </RecordModal>
  )
}
