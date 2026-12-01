import * as React from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Button, CircularProgress, Box } from '@mui/material'
import { api } from '@shared/api/client'
import { apiErrorToMessage } from '@shared/api/error'
import { useToast } from '@shared/ui/toast'
import { useAuth } from '../../../auth/AuthProvider'
import { PERMS } from '../../../auth/perms'
import { CampoIcon, PageHead } from '../../../ui/campo'
import WikiCategoryManager from '../../../ui/WikiCategoryManager'
import { fetchAll } from '../../../api/fetchAll'
import { KIND, ago, dIt, langTone, type ChangeItem, type RecentVisit, type SearchResult, type WikiCategory, type WikiPageRow, type WikiQuery, type WikiSystem } from './model'
import { CopyButton, WikiRoot } from './parts'
import PageWindow from './PageWindow'
import SystemManager from './SystemManager'

/*
 * Wiki · Banco di lavoro (anteprima design-previews/wiki-nuova/a-banco.html). Si parte dalla ricerca, che trova
 * anche le sezioni dentro le pagine e il testo delle query; sotto, il banco del tecnico: da dove riprendere, cosa è
 * cambiato, le query più usate da copiare, le preferite e le cartelle. La pagina si apre nella finestra (Pagina V2):
 * /wiki/:id, oppure /wiki/:id?issue=N quando si arriva da una issue («Mi ha risolto»).
 */

type ApiList<T> = { results?: T[] } | T[]
const listOf = <T,>(d: ApiList<T>): T[] => (Array.isArray(d) ? d : d.results ?? [])

/** Evidenzia le parole cercate (solo testo, niente HTML in ingresso). */
function Mark({ text, term }: { text: string; term: string }) {
  const words = term.trim().split(/\s+/).filter((w) => w.length > 1).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  if (!words.length) return <>{text}</>
  const parts = text.split(new RegExp(`(${words.join('|')})`, 'gi'))
  return <>{parts.map((s, i) => (i % 2 ? <mark key={i}>{s}</mark> : <React.Fragment key={i}>{s}</React.Fragment>))}</>
}

const initials = (n?: string | null) => (n ?? '').split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?'

export default function WikiBench() {
  const toast = useToast()
  const navigate = useNavigate()
  const location = useLocation()
  const { id: routeId } = useParams<{ id: string }>()
  const [params, setParams] = useSearchParams()
  const { hasPerm } = useAuth()
  const canAdd = hasPerm(PERMS.wiki.page.add)
  const canQueries = hasPerm(PERMS.wiki.query.view)
  const canManageCats = hasPerm('wiki.add_wikicategory') || hasPerm('wiki.change_wikicategory') || hasPerm('wiki.delete_wikicategory')
  const openId = routeId && /^\d+$/.test(routeId) ? Number(routeId) : params.get('open') ? Number(params.get('open')) : null
  const issueId = params.get('issue') ? Number(params.get('issue')) : null
  const folderParam = params.get('cartella')
  const systemParam = params.get('sistema')

  const [reload, setReload] = React.useState(0)
  const [pages, setPages] = React.useState<WikiPageRow[] | null>(null)
  const [cats, setCats] = React.useState<WikiCategory[]>([])
  const [recent, setRecent] = React.useState<RecentVisit[] | null>(null)
  const [changes, setChanges] = React.useState<ChangeItem[] | null>(null)
  const [topQueries, setTopQueries] = React.useState<WikiQuery[] | null>(null)
  const [catMgr, setCatMgr] = React.useState(false)
  const [systems, setSystems] = React.useState<WikiSystem[]>([])
  const [sysMgr, setSysMgr] = React.useState(false)

  React.useEffect(() => {
    let alive = true
    Promise.all([
      fetchAll<WikiPageRow>('/wiki-pages/', { ordering: '-updated_at' }),
      api.get<ApiList<WikiCategory>>('/wiki-categories/', { params: { ordering: 'sort_order,name', page_size: 200 } }),
    ]).then(([p, c]) => { if (alive) { setPages(p); setCats(listOf(c.data)) } }).catch((e) => toast.error(apiErrorToMessage(e)))
    api.get<ApiList<WikiSystem>>('/wiki-systems/', { params: { page_size: 200 } }).then((r) => { if (alive) setSystems(listOf(r.data)) }).catch(() => {})
    api.get<RecentVisit[]>('/wiki-pages/recent/').then((r) => { if (alive) setRecent(r.data) }).catch(() => { if (alive) setRecent([]) })
    api.get<ChangeItem[]>('/wiki-pages/changes/').then((r) => { if (alive) setChanges(r.data) }).catch(() => { if (alive) setChanges([]) })
    if (canQueries) api.get<ApiList<WikiQuery>>('/wiki-queries/', { params: { ordering: '-use_count', page_size: 3 } }).then((r) => { if (alive) setTopQueries(listOf(r.data)) }).catch(() => { if (alive) setTopQueries([]) })
    return () => { alive = false }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reload, canQueries])

  // Gestione cartelle aperta da altre pagine (es. Impostazioni).
  React.useEffect(() => {
    const st = location.state as { openCategoryManager?: boolean } | null
    if (canManageCats && st?.openCategoryManager) { setCatMgr(true); navigate(location.pathname + location.search, { replace: true, state: {} }) }
  }, [canManageCats, location.pathname, location.search, location.state, navigate])

  // ── Ricerca ─────────────────────────────────────────────
  const [q, setQ] = React.useState('')
  const [scope, setScope] = React.useState<'all' | 'pages' | 'queries'>('all')
  const [res, setRes] = React.useState<SearchResult | null>(null)
  const [searching, setSearching] = React.useState(false)
  const inputRef = React.useRef<HTMLInputElement | null>(null)
  const term = q.trim()
  React.useEffect(() => {
    if (term.length < 2) { setRes(null); setSearching(false); return }
    let alive = true
    setSearching(true)
    const quick = window.setTimeout(() => {
      api.get<SearchResult>('/wiki-search/', { params: { q: term } }).then((r) => { if (alive) setRes(r.data) }).catch(() => {}).finally(() => { if (alive) setSearching(false) })
    }, 220)
    // Si registra solo la ricerca su cui ci si ferma (per «Cercate e non trovate»).
    const logged = window.setTimeout(() => { api.get('/wiki-search/', { params: { q: term, log: 1 } }).catch(() => {}) }, 1600)
    // Se si scrive ancora o si svuota il campo, la ricerca in corso non conta più: la rotella si ferma qui.
    return () => { alive = false; setSearching(false); window.clearTimeout(quick); window.clearTimeout(logged) }
  }, [term])
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null
      if (e.key === '/' && !openId && el?.tagName !== 'INPUT' && el?.tagName !== 'TEXTAREA' && !el?.isContentEditable) { e.preventDefault(); inputRef.current?.focus() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [openId])

  // ── Apertura della pagina e ‹ › ─────────────────────────
  const folder = React.useMemo(() => (folderParam != null ? cats.find((c) => String(c.id) === folderParam) ?? (folderParam === '0' ? { id: 0, name: 'Senza cartella' } : null) : null), [folderParam, cats])
  const system = React.useMemo(() => (systemParam != null ? systems.find((s) => String(s.id) === systemParam) ?? null : null), [systemParam, systems])
  const systemPages = React.useMemo(() => (system && pages ? pages.filter((p) => p.system === system.id).sort((a, b) => a.title.localeCompare(b.title, 'it')) : []), [system, pages])
  const folderPages = React.useMemo(() => (folder && pages ? pages.filter((p) => (p.category ?? 0) === folder.id).sort((a, b) => a.title.localeCompare(b.title, 'it')) : []), [folder, pages])
  const navList: number[] = React.useMemo(() => {
    if (folder) return folderPages.map((p) => p.id)
    if (system) return systemPages.map((p) => p.id)
    if (res?.pages.length) return res.pages.map((p) => p.id)
    const cur = pages?.find((p) => p.id === openId)
    return (pages ?? []).filter((p) => (p.category ?? 0) === (cur?.category ?? 0)).sort((a, b) => a.title.localeCompare(b.title, 'it')).map((p) => p.id)
  }, [folder, folderPages, system, systemPages, res, pages, openId])
  const idx = openId != null ? navList.indexOf(openId) : -1
  const keep = (extra: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    Object.entries(extra).forEach(([k, v]) => (v == null ? next.delete(k) : next.set(k, v)))
    next.delete('open')
    return next.toString() ? `?${next.toString()}` : ''
  }
  const openPage = (pid: number) => navigate(`/wiki/${pid}${keep({})}`)
  const closePage = () => navigate(`/wiki${keep({ issue: null })}`)
  const go = (k: string, v: string | null) => { const next = new URLSearchParams(params); if (v == null) next.delete(k); else next.set(k, v); setParams(next) }

  const counts = React.useMemo(() => {
    const m: Record<number, number> = {}
    ;(pages ?? []).forEach((p) => { m[p.category ?? 0] = (m[p.category ?? 0] ?? 0) + 1 })
    return m
  }, [pages])
  const favorites = (pages ?? []).filter((p) => p.is_favorite).slice(0, 6)
  const folderList = [...cats, ...(counts[0] ? [{ id: 0, name: 'Senza cartella' }] : [])]

  const results = res && (
    <div aria-live="polite">
      {scope !== 'queries' && res.sections[0] ? (
        <div className="rgroup">
          <h2><CampoIcon name="arrowR" size={14} />Risposta diretta</h2>
          <div className="answer">
            <div className="path"><CampoIcon name="file" size={13} />{res.sections[0].page_title}<CampoIcon name="chevR" size={13} /><b>{res.sections[0].section}</b></div>
            <h3><Mark text={res.sections[0].section} term={term} /> · {res.sections[0].page_title}</h3>
            <p><Mark text={res.sections[0].snippet} term={term} /></p>
            <button type="button" className="btn go" onClick={() => openPage(res.sections[0].page_id)}>Apri la sezione<CampoIcon name="arrowR" size={14} /></button>
          </div>
        </div>
      ) : null}
      {scope !== 'queries' ? (
        <div className="rgroup">
          <h2><CampoIcon name="file" size={14} />Pagine · {res.pages.length}</h2>
          {res.pages.length ? (
            <div className="panel">
              {res.pages.map((p) => (
                <button key={p.id} type="button" className="hit" onClick={() => openPage(p.id)}>
                  <CampoIcon name={KIND[p.kind]?.icon ?? 'file'} size={16} />
                  <span><div className="t"><Mark text={p.title} term={term} /></div><div className="s"><Mark text={p.snippet} term={term} /></div>
                    <div className="m">{p.kb_code ? <span className="kb">{p.kb_code}</span> : null}<span>{KIND[p.kind]?.label}</span>{p.category_name ? <span>{p.category_name}</span> : null}<span>aggiornata {dIt(p.updated_at)}</span></div></span>
                  <span className="tag">{p.view_count} letture</span>
                </button>
              ))}
            </div>
          ) : <div className="panel empty">Nessuna pagina per «{term}». Prova con un AE title, il nome del sistema o il messaggio di errore.{canAdd ? <> <button type="button" className="btn btn-ghost sm" onClick={() => navigate(`/wiki/new?titolo=${encodeURIComponent(term)}`)}>Scrivi una pagina</button></> : null}</div>}
        </div>
      ) : null}
      {scope !== 'pages' && canQueries ? (
        <div className="rgroup">
          <h2><CampoIcon name="terminal" size={14} />Query · {res.queries.length}</h2>
          {res.queries.length ? (
            <div className="panel"><div className="qlist">
              {res.queries.map((x) => (
                <div key={x.id} className="qi">
                  <span className="t"><Mark text={x.title} term={term} /></span>
                  <span className="m">{x.language_label ? <span className={`tag ${langTone(x.language_key)}`}>{x.language_label}</span> : null}copiata {x.use_count} {x.use_count === 1 ? 'volta' : 'volte'}</span>
                  <CopyButton text={x.body} say="Query copiata" onCopied={() => { api.post(`/wiki-queries/${x.id}/use/`).catch(() => {}) }} />
                  <pre>{x.body}</pre>
                </div>
              ))}
            </div></div>
          ) : <div className="panel empty">Nessuna query per «{term}».</div>}
        </div>
      ) : null}
    </div>
  )

  return (
    <>
      <PageHead title="Wiki" primary={canAdd ? <Button variant="contained" startIcon={<CampoIcon name="plus" size={16} />} onClick={() => navigate(folder && folder.id ? `/wiki/new?cartella=${folder.id}` : '/wiki/new')}>Nuova pagina</Button> : null} />
      <WikiRoot>
        <div className="wrap">
          <div className="finder">
            <label className="big">
              <CampoIcon name="search" size={18} />
              <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setQ('') }}
                placeholder="Cerca una procedura, un errore, un AE title o una query…" aria-label="Cerca nella Wiki" autoComplete="off" />
              {searching ? <CircularProgress size={16} /> : <kbd>/</kbd>}
            </label>
            <div className="scope">
              <div className="seg" role="group" aria-label="Dove cercare">
                <button type="button" aria-pressed={scope === 'all'} onClick={() => setScope('all')}>Tutto</button>
                <button type="button" aria-pressed={scope === 'pages'} onClick={() => setScope('pages')}>Pagine</button>
                {canQueries ? <button type="button" aria-pressed={scope === 'queries'} onClick={() => setScope('queries')}>Query</button> : null}
              </div>
              {folder ? <button type="button" className="btn btn-ghost sm" onClick={() => go('cartella', null)}><CampoIcon name="x" size={13} />Cartella {folder.name}</button> : null}
              {system ? <button type="button" className="btn btn-ghost sm" onClick={() => go('sistema', null)}><CampoIcon name="x" size={13} />Sistema {system.name}</button> : null}
              <span className="hint">Cerca anche dentro le sezioni{canQueries ? ' e nel testo delle query' : ''}</span>
            </div>
          </div>

          {term.length >= 2 ? results : system ? (
            <div className="rgroup">
              <h2><CampoIcon name="server" size={14} />{system.name}{system.description ? ` · ${system.description}` : ''} · {systemPages.length} {systemPages.length === 1 ? 'pagina' : 'pagine'}</h2>
              <div className="panel">
                {systemPages.length ? systemPages.map((p) => (
                  <button key={p.id} type="button" className="hit" onClick={() => openPage(p.id)}>
                    <CampoIcon name={KIND[p.kind]?.icon ?? 'file'} size={16} />
                    <span><div className="t">{p.title}</div>{p.summary ? <div className="s">{p.summary}</div> : null}
                      <div className="m">{p.kb_code ? <span className="kb">{p.kb_code}</span> : null}<span>{KIND[p.kind]?.label}</span>{p.category_name ? <span>{p.category_name}</span> : null}<span>aggiornata {dIt(p.updated_at)}</span></div></span>
                    <span className="tag">{p.view_count ?? 0} letture</span>
                  </button>
                )) : <div className="empty">Nessuna pagina legata a questo sistema: si lega da «Modifica» della pagina.</div>}
              </div>
            </div>
          ) : folder ? (
            <div className="rgroup">
              <h2><CampoIcon name="folder" size={14} />{folder.name} · {folderPages.length} {folderPages.length === 1 ? 'pagina' : 'pagine'}</h2>
              <div className="panel">
                {folderPages.length ? folderPages.map((p) => (
                  <button key={p.id} type="button" className="hit" onClick={() => openPage(p.id)}>
                    <CampoIcon name={KIND[p.kind]?.icon ?? 'file'} size={16} />
                    <span><div className="t">{p.title}</div>{p.summary ? <div className="s">{p.summary}</div> : null}
                      <div className="m">{p.kb_code ? <span className="kb">{p.kb_code}</span> : null}<span>{KIND[p.kind]?.label}</span><span>aggiornata {dIt(p.updated_at)}</span>{!p.is_published ? <span className="badge warn">Bozza</span> : null}</div></span>
                    <span className="tag">{p.view_count ?? 0} letture</span>
                  </button>
                )) : <div className="empty">Nessuna pagina in questa cartella.</div>}
              </div>
            </div>
          ) : (
            <div className="bench">
              <div className="col">
                <section className="panel">
                  <header><h2><CampoIcon name="history" size={16} />Riprendi da dove eri</h2><span className="end"><span className="n">aperte da te di recente</span></span></header>
                  {recent === null ? <div className="empty">…</div> : recent.length ? (
                    <div className="resume">
                      {recent.map((r) => (
                        <button key={r.id} type="button" onClick={() => openPage(r.id)}>
                          <span className="ix"><CampoIcon name={KIND[r.kind]?.icon ?? 'file'} size={16} /></span>
                          <span><div className="t">{r.title}</div><div className="d">{r.section ? <>eri a <b>{r.section}</b></> : r.category_name ?? KIND[r.kind]?.label}</div></span>
                          <span className="at">{ago(r.visited_at)}</span>
                        </button>
                      ))}
                    </div>
                  ) : <div className="empty">Le pagine che apri compaiono qui, con la sezione dove eri arrivato.</div>}
                </section>
                <div className="halves">
                <section className="panel">
                  <header><h2><CampoIcon name="folder" size={16} />Cartelle</h2><span className="end">{canManageCats ? <button type="button" className="btn btn-ghost sm" onClick={() => setCatMgr(true)}>Gestisci</button> : null}</span></header>
                  {pages === null ? <Box sx={{ display: 'grid', placeItems: 'center', py: 3 }}><CircularProgress size={20} /></Box> : (
                    <div className="folders">
                      {folderList.map((c) => <button key={c.id} type="button" onClick={() => go('cartella', String(c.id))}><CampoIcon name="folder" size={15} /><span>{c.name}</span><span>{counts[c.id] ?? 0}</span></button>)}
                    </div>
                  )}
                </section>
                <section className="panel">
                  <header><h2><CampoIcon name="server" size={16} />Sistemi</h2><span className="end">{canManageCats ? <button type="button" className="btn btn-ghost sm" onClick={() => setSysMgr(true)}>Gestisci</button> : null}</span></header>
                  {systems.length ? (
                    <div className="systems">
                      {systems.map((s) => {
                        const ps = (pages ?? []).filter((p) => p.system === s.id)
                        const n = (k: string) => ps.filter((p) => p.kind === k).length
                        return (
                          <button key={s.id} type="button" onClick={() => go('sistema', String(s.id))}>
                            <span className="ix"><CampoIcon name="server" size={15} /></span>
                            <span className="nm"><b>{s.name}</b>{s.description ? <small>{s.description}</small> : null}</span>
                            <span className="ct">
                              {n('errore') ? <span><b>{n('errore')}</b> {n('errore') === 1 ? 'errore noto' : 'errori noti'}</span> : null}
                              {n('procedura') ? <span><b>{n('procedura')}</b> {n('procedura') === 1 ? 'procedura' : 'procedure'}</span> : null}
                              {n('checklist') ? <span><b>{n('checklist')}</b> checklist</span> : null}
                              {n('libera') ? <span><b>{n('libera')}</b> {n('libera') === 1 ? 'pagina' : 'pagine'}</span> : null}
                              {!ps.length ? <span>nessuna pagina</span> : null}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  ) : <div className="empty">{canManageCats ? <>Nessun sistema. <button type="button" className="btn btn-ghost sm" onClick={() => setSysMgr(true)}>Aggiungi i sistemi</button></> : 'Nessun sistema ancora.'}</div>}
                </section>
                </div>
                
              </div>
              <div className="col">
                {canQueries ? (
                  <section className="panel">
                    <header><h2><CampoIcon name="terminal" size={16} />Query a portata di mano</h2><span className="end"><button type="button" className="btn btn-ghost sm" onClick={() => navigate('/wiki/queries')}>Tutte</button></span></header>
                    {topQueries === null ? <div className="empty">…</div> : topQueries.length ? (
                      <div className="qlist">
                        {topQueries.map((x) => (
                          <div key={x.id} className="qi">
                            <span className="t">{x.title}</span>
                            <span className="m">{x.language_label ? <span className={`tag ${langTone(x.language_key)}`}>{x.language_label}</span> : null}{x.use_count} {x.use_count === 1 ? 'volta' : 'volte'}</span>
                            <CopyButton text={x.body} say="Query copiata" onCopied={() => { api.post(`/wiki-queries/${x.id}/use/`).catch(() => {}) }} />
                            <pre>{x.body}</pre>
                          </div>
                        ))}
                      </div>
                    ) : <div className="empty">Nessuna query salvata.</div>}
                  </section>
                ) : null}
                <section className="panel">
                  <header><h2><CampoIcon name="star" size={16} />Preferite</h2><span className="end"><span className="n">{favorites.length}</span></span></header>
                  {favorites.length ? (
                    <div className="folders">
                      {favorites.map((p) => <button key={p.id} type="button" onClick={() => openPage(p.id)}><CampoIcon name={KIND[p.kind]?.icon ?? 'file'} size={15} /><span>{p.title}</span><span className="kb">{p.kb_code?.replace(/^KB0*/, 'KB')}</span></button>)}
                    </div>
                  ) : <div className="empty">Metti la stella alle pagine che usi spesso.</div>}
                </section>
                <section className="panel">
                  <header><h2><CampoIcon name="users" size={16} />Cosa è cambiato</h2></header>
                  {changes === null ? <div className="empty">…</div> : changes.length ? (
                    <div className="feed compact">
                      {changes.slice(0, 6).map((c, i) => (
                        <div key={`${c.page_id}-${c.at}-${i}`} className="fi">
                          <span className="fav">{c.by ? initials(c.by) : <CampoIcon name="pencil" size={12} />}</span>
                          <span>{c.by ? <><b>{c.by}</b> {c.kind === 'create' ? 'ha creato' : 'ha aggiornato'}</> : c.kind === 'create' ? 'Creata' : 'Aggiornata'} <button type="button" onClick={() => openPage(c.page_id)}>{c.title}</button></span>
                          <time>{ago(c.at)}</time>
                        </div>
                      ))}
                    </div>
                  ) : <div className="empty">Nessuna modifica recente.</div>}
                </section>
                
              </div>
            </div>
          )}
        </div>
      </WikiRoot>

      {openId ? (
        <PageWindow pageId={openId} issueId={issueId} onClose={closePage}
          position={idx >= 0 && navList.length > 1 ? `${idx + 1} di ${navList.length}` : undefined}
          onPrev={idx > 0 ? () => openPage(navList[idx - 1]) : undefined}
          onNext={idx >= 0 && idx < navList.length - 1 ? () => openPage(navList[idx + 1]) : undefined}
          onChanged={() => setReload((n) => n + 1)} />
      ) : null}
      {canManageCats ? <SystemManager open={sysMgr} systems={systems} onClose={() => setSysMgr(false)} onChanged={() => setReload((n) => n + 1)} /> : null}
      {canManageCats ? <WikiCategoryManager open={catMgr} onClose={() => setCatMgr(false)} onChanged={() => setReload((n) => n + 1)} /> : null}
    </>
  )
}
