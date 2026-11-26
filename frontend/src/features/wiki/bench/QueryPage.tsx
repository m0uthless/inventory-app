import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, CircularProgress, Box } from '@mui/material'
import { api } from '@shared/api/client'
import { apiErrorToMessage } from '@shared/api/error'
import { useToast } from '@shared/ui/toast'
import ConfirmDeleteDialog from '@shared/ui/ConfirmDeleteDialog'
import { useAuth } from '../../../auth/AuthProvider'
import { PERMS } from '../../../auth/perms'
import { CampoIcon, PageHead } from '../../../ui/campo'
import { fetchAll } from '../../../api/fetchAll'
import { dIt, fillParams, langTone, queryParams, type WikiPageRow } from './model'
import { CopyButton, WikiRoot } from './parts'
import QueryFormDialog, { type Language, type QueryRow } from './QueryFormDialog'

/*
 * Query della Wiki (anteprima a-banco.html › Query): come gli altri elenchi di Archie, con le viste per linguaggio,
 * la ricerca anche nel testo e la riga selezionata. A destra la query pronta: i parametri «:nome» si compilano
 * prima di copiare, e si vede in quali pagine è citata.
 */

type Sort = 'use' | 'upd' | 'az'
type ApiList<T> = { results?: T[] } | T[]
const listOf = <T,>(d: ApiList<T>): T[] => (Array.isArray(d) ? d : d.results ?? [])

export default function QueryPage() {
  const toast = useToast()
  const navigate = useNavigate()
  const { hasPerm } = useAuth()
  const canAdd = hasPerm(PERMS.wiki.query.add)
  const canEdit = hasPerm(PERMS.wiki.query.change)
  const canDelete = hasPerm(PERMS.wiki.query.delete)
  const [rows, setRows] = React.useState<QueryRow[] | null>(null)
  const [langs, setLangs] = React.useState<Language[]>([])
  const [pages, setPages] = React.useState<(WikiPageRow & { structure?: { query_ids?: number[] } })[]>([])
  const [view, setView] = React.useState<number | 'all'>('all')
  const [q, setQ] = React.useState('')
  const [sort, setSort] = React.useState<Sort>('use')
  const [sel, setSel] = React.useState<number | null>(null)
  const [values, setValues] = React.useState<Record<string, string>>({})
  const [form, setForm] = React.useState<{ open: boolean; initial: QueryRow | null }>({ open: false, initial: null })
  const [del, setDel] = React.useState<QueryRow | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [reload, setReload] = React.useState(0)

  React.useEffect(() => {
    fetchAll<QueryRow>('/wiki-queries/', { ordering: '-use_count' }).then(setRows).catch((e) => { toast.error(apiErrorToMessage(e)); setRows([]) })
    api.get<ApiList<Language>>('/wiki-query-languages/').then((r) => setLangs(listOf(r.data))).catch(() => {})
    fetchAll<WikiPageRow & { structure?: { query_ids?: number[] } }>('/wiki-pages/', {}).then(setPages).catch(() => {})
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reload])

  const term = q.trim().toLowerCase()
  const list = (rows ?? [])
    .filter((r) => view === 'all' || r.language === view)
    .filter((r) => !term || `${r.title} ${r.description ?? ''} ${r.body} ${(r.tags ?? []).join(' ')}`.toLowerCase().includes(term))
    .sort((a, b) => (sort === 'use' ? b.use_count - a.use_count : sort === 'upd' ? String(b.updated_at).localeCompare(String(a.updated_at)) : a.title.localeCompare(b.title, 'it')))
  const cur = list.find((r) => r.id === sel) ?? list[0] ?? null
  React.useEffect(() => { setValues({}) }, [cur?.id])
  const params = cur ? queryParams(cur.body) : []
  const ready = cur ? fillParams(cur.body, values) : ''
  const citedIn = cur ? pages.filter((p) => p.structure?.query_ids?.includes(cur.id)) : []
  const counts = (id: number) => (rows ?? []).filter((r) => r.language === id).length

  const remove = async () => {
    if (!del) return
    setBusy(true)
    try { await api.delete(`/wiki-queries/${del.id}/`); toast.success('Query spostata nel cestino'); setDel(null); setSel(null); setReload((n) => n + 1) } catch (e) { toast.error(apiErrorToMessage(e)) } finally { setBusy(false) }
  }

  // Il testo con i parametri compilati evidenziati.
  const highlighted = (body: string) => {
    const parts = body.split(/((?<![:\w]):[a-zA-Z_]\w*)/g)
    return parts.map((s, i) => {
      if (i % 2 === 0) return <React.Fragment key={i}>{s}</React.Fragment>
      const v = values[s.slice(1)]?.trim()
      return <span key={i} className="pv-p">{v || s}</span>
    })
  }

  return (
    <>
      <PageHead title="Query" primary={canAdd ? <Button variant="contained" startIcon={<CampoIcon name="plus" size={16} />} onClick={() => setForm({ open: true, initial: null })}>Nuova query</Button> : null} />
      <WikiRoot>
        <div className="wrap">
          <div className="qpage">
            <section className="panel" aria-label="Elenco delle query">
              <div className="views" role="tablist" aria-label="Linguaggi">
                <button type="button" className="vt" role="tab" aria-selected={view === 'all'} onClick={() => setView('all')}>Tutte <span className="c">{rows?.length ?? ''}</span></button>
                {langs.filter((l) => counts(l.id)).map((l) => <button key={l.id} type="button" className="vt" role="tab" aria-selected={view === l.id} onClick={() => setView(l.id)}>{l.label} <span className="c">{counts(l.id)}</span></button>)}
              </div>
              <div className="qtools">
                <label className="field"><CampoIcon name="search" size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cerca nel titolo, nella descrizione e nel testo della query" aria-label="Cerca query" /></label>
                <div className="seg" role="group" aria-label="Ordina">
                  <button type="button" aria-pressed={sort === 'use'} onClick={() => setSort('use')}>Più usate</button>
                  <button type="button" aria-pressed={sort === 'upd'} onClick={() => setSort('upd')}>Aggiornate</button>
                  <button type="button" aria-pressed={sort === 'az'} onClick={() => setSort('az')}>A–Z</button>
                </div>
              </div>
              {rows === null ? <Box sx={{ display: 'grid', placeItems: 'center', py: 6 }}><CircularProgress size={22} /></Box> : list.length ? (
                <table className="qt">
                  <thead><tr><th>Query</th><th className="hide-s">Linguaggio</th><th className="r hide-s">Copiata</th><th className="hide-s">Aggiornata</th></tr></thead>
                  <tbody>
                    {list.map((r) => (
                      <tr key={r.id} className={cur?.id === r.id ? 'sel' : undefined} onClick={() => setSel(r.id)} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') setSel(r.id) }}>
                        <td><div className="t">{r.title}</div>{r.description ? <div className="d">{r.description.split('\n')[0]}</div> : null}</td>
                        <td className="hide-s">{r.language_label ? <span className={`tag ${langTone(r.language_key)}`}>{r.language_label}</span> : null}</td>
                        <td className="r hide-s">{r.use_count}</td>
                        <td className="hide-s">{dIt(r.updated_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : <div className="empty">{term ? `Nessuna query per «${q.trim()}».` : 'Nessuna query salvata.'}</div>}
            </section>

            {cur ? (
              <section className="panel qdetail" aria-label="Query selezionata">
                <header>
                  <h3>{cur.language_label ? <span className={`tag ${langTone(cur.language_key)}`}>{cur.language_label}</span> : null}</h3>
                  <span className="end">
                    {canEdit ? <button type="button" className="icon-btn sm" aria-label="Modifica la query" title="Modifica" onClick={() => setForm({ open: true, initial: cur })}><CampoIcon name="pencil" size={15} /></button> : null}
                    {canDelete ? <button type="button" className="icon-btn sm" aria-label="Sposta nel cestino" title="Sposta nel cestino" onClick={() => setDel(cur)}><CampoIcon name="trash" size={15} /></button> : null}
                  </span>
                </header>
                <div className="pb">
                  <h2>{cur.title}</h2>
                  {cur.description ? <p className="desc">{cur.description}</p> : null}
                  {params.length ? (
                    <div className="params">
                      <h3>Parametri · si compilano prima di copiare</h3>
                      {params.map((n) => (
                        <label key={n} className="prm"><span className="mono">:{n}</span><span className="field"><input value={values[n] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [n]: e.target.value }))} aria-label={n} placeholder="valore" /></span></label>
                      ))}
                    </div>
                  ) : null}
                  <div className="code" style={{ margin: 0 }}>
                    <div className="ch"><CampoIcon name="database" size={13} />{cur.body.split('\n').length} {cur.body.split('\n').length === 1 ? 'riga' : 'righe'}{cur.language_label ? ` · ${cur.language_label}` : ''}
                      <CopyButton dark text={ready} label="Copia la query" say={params.length ? 'Query copiata con i parametri' : 'Query copiata'} onCopied={() => { api.post(`/wiki-queries/${cur.id}/use/`).catch(() => {}) }} />
                    </div>
                    <pre>{highlighted(cur.body)}</pre>
                  </div>
                  {citedIn.length ? (
                    <div className="usedin">Citata in {citedIn.map((p) => <button key={p.id} type="button" className="tag" style={{ cursor: 'pointer', color: 'var(--ink)', border: 0 }} onClick={() => navigate(`/wiki/${p.id}`)}><CampoIcon name="file" size={12} />{p.title}</button>)}</div>
                  ) : null}
                  <div className="usedin">{cur.created_by_username ? `Creata da ${cur.created_by_username} · ` : ''}copiata {cur.use_count} {cur.use_count === 1 ? 'volta' : 'volte'}</div>
                </div>
              </section>
            ) : null}
          </div>
        </div>
      </WikiRoot>
      <QueryFormDialog open={form.open} initial={form.initial} languages={langs} onClose={() => setForm({ open: false, initial: null })} onSaved={() => setReload((n) => n + 1)} />
      <ConfirmDeleteDialog open={Boolean(del)} busy={busy} title="Spostare la query nel cestino?" description={del ? `«${del.title}» si potrà ripristinare dal Cestino.` : ''} confirmText="Sposta nel cestino" onClose={() => setDel(null)} onConfirm={() => void remove()} />
    </>
  )
}
