import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, IconButton, ListItemIcon, Menu, MenuItem, Tooltip, Box } from '@mui/material'
import { api } from '@shared/api/client'
import { apiErrorToMessage } from '@shared/api/error'
import { useToast } from '@shared/ui/toast'
import { copyToClipboard } from '@shared/utils/clipboard'
import ConfirmDeleteDialog from '@shared/ui/ConfirmDeleteDialog'
import { useAuth } from '../../../auth/AuthProvider'
import { PERMS } from '../../../auth/perms'
import {
  BandChip, BandProp, CampoIcon, FileTiles, RecordModal, RecordSection, bandButtonSx, bandSolidSx, fmtBytes, useShownWhenReady,
} from '../../../ui/campo'
import type { WikiAttachment } from '../WikiAttachmentsTab'
import type { WikiRevision } from '../WikiRevisionsTab'
import type { WikiLink } from '../WikiLinkedCustomersTab'
import { KIND, ago, dIt, dItY, langTone, type PageUsage, type WikiPageDetail, type WikiQuery } from './model'
import { CopyButton, StructuredBody, WikiRoot } from './parts'

/*
 * Finestra della pagina (anteprima a-banco.html › Pagina V2): la pagina ha un modello e si apre nella
 * finestra di Archie sopra il banco, come una issue o un cliente. In cima il messaggio di errore da copiare,
 * poi i campi del modello (o il testo della pagina libera); a destra dati, query collegate, dove è usata,
 * allegati e revisioni. Da una issue (`issueId`) l'azione principale è «Mi ha risolto», che la collega come procedura.
 */

type Props = {
  pageId: number
  issueId?: number | null
  position?: string
  onPrev?: () => void
  onNext?: () => void
  onClose: () => void
  onChanged?: () => void
}

type ApiList<T> = { results?: T[] } | T[]

/** Nelle pagine libere «- [ ] passo» arriva come voce di elenco con «[ ]» davanti: diventa un passo da spuntare. */
const tasksToChecks = (html: string) => html
  .replace(/<li>\s*\[ \]\s*/g, '<li data-task="0">')
  .replace(/<li>\s*\[[xX]\]\s*/g, '<li data-task="1">')
const listOf = <T,>(d: ApiList<T>): T[] => (Array.isArray(d) ? d : d.results ?? [])

export default function PageWindow(p: Props) {
  const toast = useToast()
  const navigate = useNavigate()
  const { hasPerm } = useAuth()
  const canEdit = hasPerm(PERMS.wiki.page.change)
  const canDelete = hasPerm(PERMS.wiki.page.delete)
  const [page, setPage] = React.useState<WikiPageDetail | null>(null)
  const [html, setHtml] = React.useState<string | null>(null)
  const [usage, setUsage] = React.useState<PageUsage | null>(null)
  const [files, setFiles] = React.useState<WikiAttachment[] | null>(null)
  const [revs, setRevs] = React.useState<WikiRevision[] | null>(null)
  const [links, setLinks] = React.useState<WikiLink[] | null>(null)
  const [queries, setQueries] = React.useState<WikiQuery[]>([])
  const [menu, setMenu] = React.useState<HTMLElement | null>(null)
  const [delOpen, setDelOpen] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [linked, setLinked] = React.useState(false)
  const bodyRef = React.useRef<HTMLDivElement | null>(null)

  const load = React.useCallback(async () => {
    const id = p.pageId
    try {
      const d = (await api.get<WikiPageDetail>(`/wiki-pages/${id}/`)).data
      setPage(d)
      if (d.kind === 'libera') {
        api.get<{ html: string }>(`/wiki-pages/${id}/render/`).then((r) => setHtml(tasksToChecks(r.data.html ?? ''))).catch(() => setHtml(''))
      } else setHtml('')
      const qids = d.structure?.query_ids ?? []
      Promise.all(qids.map((q) => api.get<WikiQuery>(`/wiki-queries/${q}/`).then((r) => r.data).catch(() => null)))
        .then((qs) => setQueries(qs.filter(Boolean) as WikiQuery[]))
    } catch (e) {
      toast.error(apiErrorToMessage(e)); p.onClose()
    }
    api.get<PageUsage>(`/wiki-pages/${id}/usage/`).then((r) => setUsage(r.data)).catch(() => setUsage({ resolved_count: 0, last_used_at: null, open: [] }))
    api.get<ApiList<WikiAttachment>>('/wiki-attachments/', { params: { page_id: id, page_size: 50 } }).then((r) => setFiles(listOf(r.data))).catch(() => setFiles([]))
    api.get<ApiList<WikiRevision>>('/wiki-revisions/', { params: { page_id: id, page_size: 5, ordering: '-revision_number' } }).then((r) => setRevs(listOf(r.data))).catch(() => setRevs([]))
    api.get<ApiList<WikiLink>>('/wiki-links/', { params: { page_id: id, page_size: 50 } }).then((r) => setLinks(listOf(r.data))).catch(() => setLinks([]))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.pageId])

  React.useEffect(() => {
    setPage(null); setHtml(null); setUsage(null); setFiles(null); setRevs(null); setLinks(null); setQueries([]); setLinked(false)
    void load()
    api.post(`/wiki-pages/${p.pageId}/view/`, {}).catch(() => {})
  }, [p.pageId, load])

  // «Riprendi da dove eri»: ricorda la sezione che si sta leggendo.
  React.useEffect(() => {
    const root = bodyRef.current
    if (!root || !page) return
    const heads = [...root.querySelectorAll('h2')]
    if (!heads.length) return
    let timer = 0
    const io = new IntersectionObserver((entries) => {
      const vis = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
      if (!vis) return
      const section = (vis.target as HTMLElement).innerText.trim()
      window.clearTimeout(timer)
      timer = window.setTimeout(() => { api.post(`/wiki-pages/${p.pageId}/view/`, { section, section_only: true }).catch(() => {}) }, 1500)
    }, { rootMargin: '0px 0px -60% 0px' })
    heads.forEach((h) => io.observe(h))
    return () => { io.disconnect(); window.clearTimeout(timer) }
  }, [page, html, p.pageId])

  // Collegamenti interni nel testo libero: restano dentro Archie.
  const onBodyClick = (e: React.MouseEvent) => {
    const li = (e.target as HTMLElement).closest('li[data-task]') as HTMLElement | null
    if (li) { li.dataset.task = li.dataset.task === '1' ? '0' : '1'; return }
    const a = (e.target as HTMLElement).closest('a')
    const href = a?.getAttribute('href') ?? ''
    if (a && href.startsWith('/') && !e.metaKey && !e.ctrlKey) { e.preventDefault(); navigate(href) }
  }

  const shown = useShownWhenReady(Boolean(page && html !== null && usage && files && revs && links))
  if (!page) return null
  const s = page.structure ?? {}
  const customers = (links ?? []).filter((l) => l.entity_type === 'customer')
  const steps = s.steps?.length ?? 0
  const rate = async (n: number) => {
    if (page.current_user_rating) return
    try { setPage((await api.post<WikiPageDetail>(`/wiki-pages/${page.id}/rate/`, { rating: n })).data); toast.success('Grazie: voto registrato') } catch (e) { toast.error(apiErrorToMessage(e)) }
  }
  const toggleFav = async () => {
    try {
      const on = !page.is_favorite
      if (on) await api.post(`/wiki-pages/${page.id}/favorite/`); else await api.delete(`/wiki-pages/${page.id}/favorite/`)
      setPage({ ...page, is_favorite: on }); toast.success(on ? 'Aggiunta ai preferiti' : 'Tolta dai preferiti')
    } catch (e) { toast.error(apiErrorToMessage(e)) }
  }
  const solved = async () => {
    if (!p.issueId) return
    setBusy(true)
    try {
      await api.post('/wiki-links/', { page: page.id, entity_type: 'issue', entity_id: p.issueId })
      setLinked(true); toast.success(`Collegata alla issue #${p.issueId} come procedura`)
      api.get<PageUsage>(`/wiki-pages/${page.id}/usage/`).then((r) => setUsage(r.data)).catch(() => {})
    } catch (e) { toast.error(apiErrorToMessage(e)) } finally { setBusy(false) }
  }
  const pdf = async () => {
    try {
      const res = await api.get(`/wiki-pages/${page.id}/export-pdf/`, { responseType: 'blob' })
      const url = URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }))
      const a = document.createElement('a'); a.href = url; a.download = `${page.slug || `wiki-${page.id}`}.pdf`; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url)
    } catch (e) { toast.error(apiErrorToMessage(e)) }
  }
  const restoreRev = async (r: WikiRevision) => {
    try { await api.post(`/wiki-revisions/${r.id}/restore/`); toast.success(`Ripristinata la versione ${r.revision_number}`); void load(); p.onChanged?.() } catch (e) { toast.error(apiErrorToMessage(e)) }
  }
  const del = async () => {
    setBusy(true)
    try { await api.delete(`/wiki-pages/${page.id}/`); toast.success('Pagina spostata nel cestino'); setDelOpen(false); p.onChanged?.(); p.onClose() } catch (e) { toast.error(apiErrorToMessage(e)) } finally { setBusy(false) }
  }
  const edit = () => navigate(`/wiki/${page.id}/modifica`)
  const k = KIND[page.kind]

  return (
    <RecordModal open={shown} onClose={p.onClose} ariaLabel={page.title} compact watermark={page.kb_code ? page.kb_code.replace(/^KB0*/, 'KB') : undefined}
      title={page.title}
      status={<>
        <BandChip><CampoIcon name={k.icon} size={12} />{k.label}</BandChip>
        {!page.is_published ? <BandChip>Bozza</BandChip> : null}
      </>}
      subtitle={<>{page.kb_code ? <Box component="span" sx={{ fontFamily: '"Geist Mono", monospace', fontSize: 12 }}>{page.kb_code}</Box> : null}{page.category_name ? ` · ${page.category_name}` : ''} · aggiornata il {dIt(page.updated_at)}{page.updated_by_username ? <> da <b>{page.updated_by_username}</b></> : null}</>}
      tags={<>
        {usage?.resolved_count ? <BandProp label="Issue chiuse">ha chiuso <b>{usage.resolved_count} {usage.resolved_count === 1 ? 'issue' : 'issue'}</b></BandProp> : null}
        {usage?.last_used_at ? <BandProp label="Ultima volta">ultima volta <b>{ago(usage.last_used_at)}</b></BandProp> : null}
        {steps ? <BandProp label="Passi"><b>{steps}</b> {steps === 1 ? 'passo' : 'passi'}</BandProp> : null}
        {page.rating_count ? <BandProp label="Voto"><CampoIcon name="star" size={12} /><b>{String(page.average_rating ?? '').replace('.', ',')}</b> su {page.rating_count} {page.rating_count === 1 ? 'voto' : 'voti'}</BandProp> : null}
        <BandProp label="Letture"><b>{page.view_count ?? 0}</b> letture</BandProp>
        {(page.tags ?? []).slice(0, 4).map((t) => <BandProp key={t} label={`Tag ${t}`}>tag <b>{t}</b></BandProp>)}
      </>}
      position={p.position} onPrev={p.onPrev} onNext={p.onNext}
      actions={<>
        {p.issueId ? (
          <Button variant="outlined" disabled={busy || linked} onClick={() => void solved()} startIcon={<CampoIcon name="check" size={15} />} sx={{ ...bandButtonSx, ...bandSolidSx }}>{linked ? `Collegata alla #${p.issueId}` : 'Mi ha risolto'}</Button>
        ) : canEdit ? (
          <Button variant="outlined" onClick={edit} startIcon={<CampoIcon name="pencil" size={15} />} sx={{ ...bandButtonSx, ...bandSolidSx }}>Modifica</Button>
        ) : null}
        <Tooltip title={page.is_favorite ? 'Togli dai preferiti' : 'Aggiungi ai preferiti'}>
          <IconButton aria-label={page.is_favorite ? 'Togli dai preferiti' : 'Aggiungi ai preferiti'} onClick={() => void toggleFav()} sx={{ color: page.is_favorite ? '#f3c55b' : 'rgb(255 255 255 / .85)', '& path': { fill: page.is_favorite ? 'currentColor' : 'none' }, '&:hover': { bgcolor: 'rgb(255 255 255 / .14)' } }}><CampoIcon name="star" /></IconButton>
        </Tooltip>
        <Tooltip title="Altre azioni"><IconButton aria-label="Altre azioni" onClick={(e) => setMenu(e.currentTarget)} sx={{ color: 'rgb(255 255 255 / .85)', '&:hover': { bgcolor: 'rgb(255 255 255 / .14)' } }}><CampoIcon name="more" /></IconButton></Tooltip>
        <Menu anchorEl={menu} open={Boolean(menu)} onClose={() => setMenu(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
          {p.issueId && canEdit ? <MenuItem onClick={() => { setMenu(null); edit() }}><ListItemIcon><CampoIcon name="pencil" size={16} /></ListItemIcon>Modifica</MenuItem> : null}
          <MenuItem onClick={() => { setMenu(null); void copyToClipboard(`${window.location.origin}/wiki/${page.id}`).then(() => toast.success('Link copiato')) }}><ListItemIcon><CampoIcon name="link" size={16} /></ListItemIcon>Copia il link</MenuItem>
          {page.kb_code ? <MenuItem onClick={() => { setMenu(null); void copyToClipboard(page.kb_code!).then(() => toast.success(`Copiato · ${page.kb_code}`)) }}><ListItemIcon><CampoIcon name="copy" size={16} /></ListItemIcon>Copia il codice</MenuItem> : null}
          <MenuItem onClick={() => { setMenu(null); void pdf() }}><ListItemIcon><CampoIcon name="download" size={16} /></ListItemIcon>Scarica il PDF</MenuItem>
          <MenuItem disabled={!canDelete} onClick={() => { setMenu(null); setDelOpen(true) }} sx={{ color: 'error.main' }}><ListItemIcon sx={{ color: 'error.main' }}><CampoIcon name="trash" size={16} /></ListItemIcon>Sposta nel cestino</MenuItem>
        </Menu>
      </>}>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1fr) 300px' }, gap: 2, alignItems: 'start' }}>
        <Box sx={{ bgcolor: 'background.paper', border: '1px solid', borderColor: 'divider', borderRadius: '10px', minWidth: 0 }}>
          <WikiRoot className="reading" onClick={onBodyClick}>
            <div ref={bodyRef}>
              {page.kind === 'libera' ? (
                <>
                  {page.summary ? <p className="lead-q">{page.summary}</p> : null}
                  <div className="prose-html" dangerouslySetInnerHTML={{ __html: html ?? '' }} />
                </>
              ) : (
                <StructuredBody page={page} s={s} queries={queries.length ? (
                  <>
                    <h2 id="sec-queries">Query collegate</h2>
                    {queries.map((q) => (
                      <div className="code" key={q.id}>
                        <div className="ch"><CampoIcon name="database" size={13} />{q.title}{q.language_label ? ` · ${q.language_label}` : ''}<CopyButton dark text={q.body} say="Query copiata" onCopied={() => { api.post(`/wiki-queries/${q.id}/use/`).catch(() => {}) }} /></div>
                        <pre>{q.body}</pre>
                      </div>
                    ))}
                  </>
                ) : null} />
              )}
            </div>
            {p.issueId && !linked ? (
              <div className="solved"><span className="q"><b>Ti ha risolto?</b>Stai lavorando sulla issue #{p.issueId}</span><button type="button" className="btn btn-primary sm" disabled={busy} onClick={() => void solved()}><CampoIcon name="check" size={14} />Sì, collegala alla #{p.issueId}</button></div>
            ) : null}
            <div className="rate">Ti è stata utile?
              <span className="stars" role="radiogroup" aria-label="Voto">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} type="button" aria-label={`${n} ${n === 1 ? 'stella' : 'stelle'}`} disabled={Boolean(page.current_user_rating)}
                    className={(page.current_user_rating ?? 0) >= n ? 'on' : undefined} onClick={() => void rate(n)}><CampoIcon name="star" size={16} /></button>
                ))}
              </span>
              {page.current_user_rating ? <span>Hai già votato</span> : null}
            </div>
          </WikiRoot>
        </Box>

        <Box component="aside" aria-label="Contesto della pagina" sx={{ display: 'grid', gap: 2, minWidth: 0 }}>
          <RecordSection icon={page.kind === 'errore' ? 'warning' : 'info'} title={k.label}>
            <WikiRoot>
              <dl className="kv" style={{ padding: 0 }}>
                {page.kind === 'errore' && s.error_message ? <><dt>Messaggio</dt><dd className="mono">{s.error_message.length > 60 ? `${s.error_message.slice(0, 60)}…` : s.error_message}</dd></> : null}
                {page.system_name ? <><dt>Sistema</dt><dd>{page.system_name}</dd></> : null}
                <dt>Cartella</dt><dd>{page.category_name ?? 'Senza cartella'}</dd>
                {customers.length ? <><dt>Clienti</dt><dd>{customers.map((c) => c.entity_label ?? `#${c.entity_id}`).join(', ')}</dd></> : null}
                <dt>Creata</dt><dd>{dItY(page.created_at)}{page.created_by_username ? ` · ${page.created_by_username}` : ''}</dd>
              </dl>
            </WikiRoot>
          </RecordSection>

          {usage?.open.length ? (
            <RecordSection icon="alert" title="Issue aperte che la usano">
              <WikiRoot><div className="rows" style={{ padding: 0 }}>
                {usage.open.map((i) => (
                  <button key={i.id} type="button" className="row" onClick={() => navigate(`/issues?open=${i.id}`)}>
                    <span className="lead mono" style={{ fontSize: 11 }}>#{i.id}</span>
                    <span><div className="t">{i.title}</div><div className="d">{i.customer_name ?? ''}</div></span>
                    <span className={`badge ${i.status === 'waiting' ? '' : 'info'}`}>{i.status_label}</span>
                  </button>
                ))}
              </div></WikiRoot>
            </RecordSection>
          ) : null}

          {queries.length ? (
            <RecordSection icon="database" title="Query collegate">
              <WikiRoot><div style={{ display: 'grid', gap: 8 }}>
                {queries.map((q) => (
                  <div key={q.id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ flex: 1, minWidth: 0, fontWeight: 600, fontSize: 13 }}>{q.title}</span>
                    {q.language_label ? <span className={`tag ${langTone(q.language_key)}`}>{q.language_label}</span> : null}
                    <CopyButton text={q.body} say="Query copiata" onCopied={() => { api.post(`/wiki-queries/${q.id}/use/`).catch(() => {}) }} />
                  </div>
                ))}
              </div></WikiRoot>
            </RecordSection>
          ) : null}

          <RecordSection icon="folder" title={<>Allegati{files?.length ? <Box component="span" sx={{ ml: 0.75, fontSize: 12, fontWeight: 400, color: 'text.secondary' }}>{files.length}</Box> : null}</>}>
            {files?.length ? (
              <FileTiles items={files.map((f) => ({ key: f.id, name: f.filename, url: f.preview_url ?? f.file_url, mime: f.mime_type, meta: f.size_bytes ? fmtBytes(f.size_bytes) : undefined }))} />
            ) : <WikiRoot><span style={{ fontSize: 12.5, color: 'var(--muted)' }}>Nessun allegato. Si aggiungono da «Modifica».</span></WikiRoot>}
          </RecordSection>

          <RecordSection icon="history" title="Revisioni">
            <WikiRoot>
              {revs?.length ? (
                <div className="rows" style={{ padding: 0 }}>
                  {revs.slice(0, 4).map((r) => (
                    <div key={r.id} className="row" style={{ cursor: 'default' }}>
                      <span className="lead mono" style={{ fontSize: 11 }}>v{r.revision_number}</span>
                      <span><div className="t" style={{ fontWeight: 550 }}>{r.saved_by_username ?? 'Versione salvata'}</div><div className="d">{dItY(r.saved_at)}</div></span>
                      {canEdit ? <button type="button" className="btn btn-ghost sm" onClick={() => void restoreRev(r)}>Ripristina</button> : <span />}
                    </div>
                  ))}
                </div>
              ) : <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>Nessuna revisione: è la prima versione.</span>}
            </WikiRoot>
          </RecordSection>
        </Box>
      </Box>

      <ConfirmDeleteDialog open={delOpen} busy={busy} title="Spostare la pagina nel cestino?" description={`«${page.title}» si potrà ripristinare dal Cestino.`} confirmText="Sposta nel cestino" onClose={() => setDelOpen(false)} onConfirm={() => void del()} />
    </RecordModal>
  )
}
