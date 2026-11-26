import * as React from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { CircularProgress, Box } from '@mui/material'
import { api } from '@shared/api/client'
import { apiErrorToMessage } from '@shared/api/error'
import { useToast } from '@shared/ui/toast'
import { useAuth } from '../../../auth/AuthProvider'
import { PERMS } from '../../../auth/perms'
import { CampoIcon, PageHead, fmtBytes } from '../../../ui/campo'
import RichEditor from '../../../ui/RichEditor'
import type { WikiAttachment } from '../WikiAttachmentsTab'
import { KIND, LANG_LABEL, type CommandBlock, type PageKind, type PageStructure, type WikiCategory, type WikiPageDetail, type WikiQuery, type WikiSystem } from './model'
import { WikiRoot } from './parts'

/*
 * Modifica della pagina (anteprima a-banco.html › Modifica V2): ogni pagina ha un modello e si modifica a campi.
 * Un errore noto chiede messaggio, causa, passi e comandi, così ogni pagina si legge allo stesso modo e si trova
 * anche incollando il messaggio. La pagina libera tiene l'editor di testo di sempre. /wiki/new e /wiki/:id/modifica.
 */

type ApiList<T> = { results?: T[] } | T[]
const listOf = <T,>(d: ApiList<T>): T[] => (Array.isArray(d) ? d : d.results ?? [])

type Form = {
  kind: PageKind; title: string; summary: string; category: string; system: string; tags: string; is_published: boolean; content: string
  error_message: string; cause: string; prereq: string; warning: string; notes: string
  steps: string[]; commands: CommandBlock[]; query_ids: number[]
}
const EMPTY: Form = {
  kind: 'errore', title: '', summary: '', category: '', system: '', tags: '', is_published: true, content: '<p></p>',
  error_message: '', cause: '', prereq: '', warning: '', notes: '', steps: [''], commands: [], query_ids: [],
}
const toForm = (d: WikiPageDetail): Form => {
  const s = d.structure ?? {}
  return {
    kind: d.kind, title: d.title, summary: d.summary ?? '', category: d.category ? String(d.category) : '', system: d.system ? String(d.system) : '', tags: (d.tags ?? []).join(', '),
    is_published: d.is_published, content: d.content_markdown ?? '',
    error_message: s.error_message ?? '', cause: s.cause ?? '', prereq: s.prereq ?? '', warning: s.warning ?? '', notes: s.notes ?? '',
    steps: s.steps?.length ? [...s.steps] : [''], commands: s.commands ? s.commands.map((c) => ({ ...c })) : [], query_ids: s.query_ids ?? [],
  }
}
const FIELD_LABEL: Partial<Record<keyof Form, string>> = {
  kind: 'modello', title: 'titolo', summary: 'in breve', category: 'cartella', system: 'sistema', tags: 'tag', is_published: 'pubblicazione', content: 'testo',
  error_message: 'messaggio', cause: 'perché succede', prereq: 'prima di iniziare', warning: 'avviso', notes: 'note', steps: 'passi', commands: 'comandi', query_ids: 'query',
}
const slugify = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80)

export default function PageEditor() {
  const { id } = useParams<{ id: string }>()
  const isNew = !id || id === 'new'
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const toast = useToast()
  const { hasPerm } = useAuth()
  const canQueries = hasPerm(PERMS.wiki.query.view)
  const [orig, setOrig] = React.useState<Form | null>(isNew ? { ...EMPTY, title: params.get('titolo') ?? '', category: params.get('cartella') ?? '' } : null)
  const [f, setF] = React.useState<Form | null>(orig)
  const [detail, setDetail] = React.useState<WikiPageDetail | null>(null)
  const [cats, setCats] = React.useState<WikiCategory[]>([])
  const [systems, setSystems] = React.useState<WikiSystem[]>([])
  const [queries, setQueries] = React.useState<WikiQuery[]>([])
  const [files, setFiles] = React.useState<WikiAttachment[]>([])
  const [saving, setSaving] = React.useState(false)
  const [uploading, setUploading] = React.useState(false)
  const fileRef = React.useRef<HTMLInputElement | null>(null)

  React.useEffect(() => {
    api.get<ApiList<WikiCategory>>('/wiki-categories/', { params: { ordering: 'sort_order,name', page_size: 200 } }).then((r) => setCats(listOf(r.data))).catch(() => {})
    api.get<ApiList<WikiSystem>>('/wiki-systems/', { params: { page_size: 200 } }).then((r) => setSystems(listOf(r.data))).catch(() => {})
    if (canQueries) api.get<ApiList<WikiQuery>>('/wiki-queries/', { params: { ordering: 'title', page_size: 300 } }).then((r) => setQueries(listOf(r.data))).catch(() => {})
    if (isNew) return
    api.get<WikiPageDetail>(`/wiki-pages/${id}/`).then((r) => { const fm = toForm(r.data); setDetail(r.data); setOrig(fm); setF(fm) }).catch((e) => { toast.error(apiErrorToMessage(e)); navigate('/wiki') })
    api.get<ApiList<WikiAttachment>>('/wiki-attachments/', { params: { page_id: id, page_size: 50 } }).then((r) => setFiles(listOf(r.data))).catch(() => {})
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  const back = () => navigate(isNew ? '/wiki' : `/wiki/${id}`)
  if (!f || !orig) return <Box sx={{ display: 'grid', placeItems: 'center', py: 8 }}><CircularProgress size={24} /></Box>

  const set = <K extends keyof Form>(k: K) => (v: Form[K]) => setF((x) => (x ? { ...x, [k]: v } : x))
  const changed = (Object.keys(f) as (keyof Form)[]).filter((k) => JSON.stringify(f[k]) !== JSON.stringify(orig[k]))
  const dirty = (k: keyof Form) => changed.includes(k)
  const cls = (k: keyof Form, extra = '') => `in${extra ? ` ${extra}` : ''}${!isNew && dirty(k) ? ' dirty' : ''}`
  const k = KIND[f.kind]
  const losingText = !isNew && orig.kind === 'libera' && f.kind !== 'libera' && orig.content.replace(/<[^>]+>/g, '').trim().length > 0

  const save = async () => {
    if (!f.title.trim()) { toast.error('Il titolo è obbligatorio.'); return }
    setSaving(true)
    try {
      const structure: PageStructure = f.kind === 'libera' ? {} : {
        warning: f.warning, notes: f.notes, steps: f.steps.map((s) => s.trim()).filter(Boolean), commands: f.commands.filter((c) => c.body.trim()), query_ids: f.query_ids,
        ...(f.kind === 'errore' ? { error_message: f.error_message, cause: f.cause } : {}),
        ...(f.kind === 'procedura' ? { prereq: f.prereq } : {}),
      }
      const payload: Record<string, unknown> = {
        title: f.title.trim(), summary: f.summary.trim() || null, kind: f.kind, structure,
        category: f.category ? Number(f.category) : null, system: f.system ? Number(f.system) : null, is_published: f.is_published,
        tags: f.tags.split(',').map((t) => t.trim()).filter(Boolean),
      }
      if (f.kind === 'libera') payload.content_markdown = f.content
      if (isNew) {
        let slug = slugify(f.title) || `pagina-${Date.now()}`
        try { slug = (await api.get<{ suggested_slug: string }>('/wiki-pages/slug-availability/', { params: { slug } })).data.suggested_slug || slug } catch { /* resta quello calcolato */ }
        const r = await api.post<WikiPageDetail>('/wiki-pages/', { ...payload, slug })
        toast.success('Pagina creata')
        navigate(`/wiki/${r.data.id}`, { replace: true })
      } else {
        await api.patch(`/wiki-pages/${id}/`, payload)
        toast.success('Pagina aggiornata')
        navigate(`/wiki/${id}`, { replace: true })
      }
    } catch (e) { toast.error(apiErrorToMessage(e)) } finally { setSaving(false) }
  }
  const upload = async (file: File) => {
    if (isNew) return
    setUploading(true)
    const fd = new FormData(); fd.append('page', String(id)); fd.append('file', file)
    try {
      const r = await api.post<WikiAttachment>('/wiki-attachments/upload/', fd, { headers: { 'Content-Type': 'multipart/form-data' } })
      setFiles((x) => [r.data, ...x]); toast.success('Allegato caricato')
      return r.data.preview_url ?? r.data.file_url ?? ''
    } catch (e) { toast.error(apiErrorToMessage(e)); throw e } finally { setUploading(false) }
  }
  const setStep = (i: number, v: string) => set('steps')(f.steps.map((s, j) => (j === i ? v : s)))
  const setCmd = (i: number, patch: Partial<CommandBlock>) => set('commands')(f.commands.map((c, j) => (j === i ? { ...c, ...patch } : c)))
  const catName = cats.find((c) => String(c.id) === f.category)?.name

  return (
    <>
      <PageHead title={isNew ? 'Nuova pagina' : 'Modifica pagina'} />
      <WikiRoot>
        <div className="wrap">
          <nav className="crumbs" aria-label="Percorso"><button type="button" onClick={back}><CampoIcon name="chevL" size={14} />{isNew ? 'Wiki' : detail?.title}</button></nav>
          <div className="kinds" role="group" aria-label="Modello della pagina">
            {(Object.keys(KIND) as PageKind[]).map((key) => (
              <button key={key} type="button" className="kind" aria-pressed={f.kind === key} onClick={() => set('kind')(key)}>
                <b><CampoIcon name={KIND[key].icon} size={16} />{KIND[key].label}</b><span>{KIND[key].hint}</span>
              </button>
            ))}
          </div>
          {losingText ? <div className="note" style={{ maxWidth: 'none', marginTop: -6 }}><CampoIcon name="warning" size={16} /><div><b>Il testo libero verrà sostituito</b>Con un modello la pagina si scrive a campi: copia nei campi quello che ti serve prima di salvare. La versione di adesso resta nelle revisioni.</div></div> : null}

          <div className="form">
            <section className="panel">
              <header><h2><CampoIcon name={k.icon} size={16} />{k.label}{detail?.kb_code ? ` · ${detail.kb_code}` : ''}</h2>{!isNew ? <span className="end"><span className="editing-chip">In modifica</span></span> : null}</header>
              <div className="fsec">
                <label><span className="lbl">Titolo</span><input className={cls('title')} value={f.title} onChange={(e) => set('title')(e.target.value)} autoFocus={isNew} /></label>
                {f.kind === 'errore' ? (
                  <label><span className="lbl">Messaggio di errore <em>· com'è scritto sullo schermo, si trova anche incollandolo</em></span><input className={cls('error_message', 'mono')} value={f.error_message} onChange={(e) => set('error_message')(e.target.value)} placeholder="Association rejected: calling AE not recognized" /></label>
                ) : null}
                <label><span className="lbl">In breve <em>· la prima riga che si legge e che compare nelle ricerche</em></span><input className={cls('summary')} value={f.summary} onChange={(e) => set('summary')(e.target.value)} /></label>
                {f.kind === 'libera' ? (
                  <div>
                    <span className="lbl">Testo{isNew ? <em> · le immagini si caricano dopo aver creato la pagina</em> : null}</span>
                    <RichEditor value={f.content} onChange={(html) => set('content')(html)} onImageUpload={!isNew ? (file) => upload(file).then((u) => u ?? '') : undefined} minHeight={360} />
                  </div>
                ) : (
                  <>
                    {f.kind === 'errore' ? <label><span className="lbl">Perché succede</span><textarea className={cls('cause')} value={f.cause} onChange={(e) => set('cause')(e.target.value)} /></label> : null}
                    {f.kind === 'procedura' ? <label><span className="lbl">Prima di iniziare <em>· accessi, orari, chi avvisare</em></span><textarea className={cls('prereq')} value={f.prereq} onChange={(e) => set('prereq')(e.target.value)} /></label> : null}
                    <div>
                      <span className="lbl">{k.steps} · {f.kind === 'checklist' ? 'un controllo per riga' : 'un passo per riga'}</span>
                      <div className="steps-ed">
                        {f.steps.map((s, i) => (
                          <div key={i}>
                            <b>{i + 1}</b>
                            <input className={`in${!isNew && orig.steps[i] !== s ? ' dirty' : ''}`} value={s} aria-label={`Passo ${i + 1}`} placeholder={i === f.steps.length - 1 ? 'Aggiungi un passo…' : ''}
                              onChange={(e) => setStep(i, e.target.value)}
                              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); set('steps')([...f.steps.slice(0, i + 1), '', ...f.steps.slice(i + 1)]) } }} />
                            {f.steps.length > 1 ? <button type="button" className="icon-btn sm" aria-label={`Togli il passo ${i + 1}`} onClick={() => set('steps')(f.steps.filter((_, j) => j !== i))}><CampoIcon name="x" size={14} /></button> : <span />}
                          </div>
                        ))}
                        <button type="button" className="btn btn-ghost sm" style={{ justifySelf: 'start' }} onClick={() => set('steps')([...f.steps, ''])}><CampoIcon name="plus" size={13} />Aggiungi un passo</button>
                      </div>
                    </div>
                    <div>
                      <span className="lbl">Comandi</span>
                      <div style={{ display: 'grid', gap: 8 }}>
                        {f.commands.map((c, i) => (
                          <div key={i} className="cmd-ed">
                            <div className="top">
                              <input className="in" value={c.label} placeholder="Cosa fa (es. Echo DICOM dal server PACS)" aria-label={`Descrizione del comando ${i + 1}`} onChange={(e) => setCmd(i, { label: e.target.value })} />
                              <select className="in" value={c.lang} aria-label={`Linguaggio del comando ${i + 1}`} onChange={(e) => setCmd(i, { lang: e.target.value as CommandBlock['lang'] })}>
                                {(Object.keys(LANG_LABEL) as CommandBlock['lang'][]).map((l) => <option key={l} value={l}>{LANG_LABEL[l]}</option>)}
                              </select>
                              <button type="button" className="icon-btn sm" aria-label={`Togli il comando ${i + 1}`} onClick={() => set('commands')(f.commands.filter((_, j) => j !== i))}><CampoIcon name="x" size={14} /></button>
                            </div>
                            <textarea className="in code" value={c.body} aria-label={`Testo del comando ${i + 1}`} onChange={(e) => setCmd(i, { body: e.target.value })} spellCheck={false} />
                          </div>
                        ))}
                        <button type="button" className="btn sm" style={{ justifySelf: 'start' }} onClick={() => set('commands')([...f.commands, { label: '', lang: 'bash', body: '' }])}><CampoIcon name="terminal" size={13} />Scrivi un comando</button>
                      </div>
                    </div>
                    {canQueries ? (
                      <div>
                        <span className="lbl">Query collegate</span>
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                          {f.query_ids.map((qid) => {
                            const qq = queries.find((x) => x.id === qid)
                            return <span key={qid} className="tag">{qq?.title ?? `Query #${qid}`}<button type="button" aria-label={`Togli ${qq?.title ?? 'la query'}`} onClick={() => set('query_ids')(f.query_ids.filter((x) => x !== qid))}><CampoIcon name="x" size={12} /></button></span>
                          })}
                          <select className="in" style={{ width: 240, height: 28 }} value="" aria-label="Collega una query" onChange={(e) => { const v = Number(e.target.value); if (v && !f.query_ids.includes(v)) set('query_ids')([...f.query_ids, v]) }}>
                            <option value="">Collega una query…</option>
                            {queries.filter((x) => !f.query_ids.includes(x.id)).map((x) => <option key={x.id} value={x.id}>{x.title}{x.language_label ? ` · ${x.language_label}` : ''}</option>)}
                          </select>
                        </div>
                      </div>
                    ) : null}
                    <label><span className="lbl">Avviso in cima <em>· facoltativo, per quello da non fare</em></span><input className={cls('warning')} value={f.warning} onChange={(e) => set('warning')(e.target.value)} /></label>
                    <label><span className="lbl">Note <em>· facoltative, per sito o per cliente</em></span><textarea className={cls('notes')} value={f.notes} onChange={(e) => set('notes')(e.target.value)} /></label>
                  </>
                )}
              </div>
            </section>

            <aside style={{ display: 'grid', gap: 16 }}>
              <section className="panel">
                <header><h3><CampoIcon name="eye" size={16} />Come la troveranno</h3></header>
                <div className="preview-mini">
                  {f.kind === 'errore' && f.error_message ? <span>Cercando: <b className="mono">{f.error_message.split(/\s+/).slice(0, 3).join(' ').toLowerCase()}</b></span> : null}
                  {f.system ? <span>Nel sistema <b>{systems.find((s) => String(s.id) === f.system)?.name}</b></span> : null}
                  <span>Nella cartella <b>{catName ?? 'senza cartella'}</b>{f.kind !== 'libera' ? <>, come <b>{k.label.toLowerCase()}</b></> : null}</span>
                  {f.kind !== 'libera' && f.steps.some((s) => s.trim()) ? <span>Tra le procedure da collegare alle issue, con {f.steps.filter((s) => s.trim()).length} passi da spuntare</span> : null}
                  {!f.is_published ? <span>È una bozza: la vede solo chi può modificare la Wiki</span> : null}
                </div>
              </section>
              <section className="panel">
                <header><h3><CampoIcon name="tag" size={16} />Dati della pagina</h3></header>
                <div className="fsec">
                  <label><span className="lbl">Cartella</span>
                    <select className={cls('category')} value={f.category} onChange={(e) => set('category')(e.target.value)}>
                      <option value="">Senza cartella</option>
                      {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </label>
                  <label><span className="lbl">Sistema <em>· la pagina compare nella card «Sistemi»</em></span>
                    <select className={cls('system')} value={f.system} onChange={(e) => set('system')(e.target.value)}>
                      <option value="">Nessun sistema</option>
                      {systems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </label>
                  <label><span className="lbl">Tag <em>· separati da virgola</em></span><input className={cls('tags')} value={f.tags} onChange={(e) => set('tags')(e.target.value)} placeholder="dicom, pacs" /></label>
                  <label className="sw"><span>Pubblicata · la vedono tutti</span><input type="checkbox" checked={f.is_published} onChange={(e) => set('is_published')(e.target.checked)} /></label>
                </div>
              </section>
              {!isNew ? (
                <section className="panel">
                  <header><h3><CampoIcon name="folder" size={16} />Allegati</h3><span className="end"><span className="n">{files.length}</span></span></header>
                  <div className="fsec" style={{ gap: 8 }}>
                    {files.map((x) => <div key={x.id} style={{ display: 'flex', gap: 8, fontSize: 12.5 }}><CampoIcon name="file" size={14} /><span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.filename}</span><span style={{ color: 'var(--muted)' }}>{x.size_bytes ? fmtBytes(x.size_bytes) : ''}</span></div>)}
                    <input ref={fileRef} type="file" hidden onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void upload(file).catch(() => {}) }} />
                    <button type="button" className="btn sm" style={{ justifySelf: 'start' }} disabled={uploading} onClick={() => fileRef.current?.click()}><CampoIcon name="upload" size={13} />{uploading ? 'Carico…' : 'Carica un file'}</button>
                  </div>
                </section>
              ) : null}
            </aside>
          </div>

          <div className="savebar" role="region" aria-label="Modifiche in sospeso">
            <span className="d" />
            <span className="m">{isNew ? <><b>Nuova pagina</b> · {k.label.toLowerCase()}{catName ? ` in ${catName}` : ''}</> : changed.length ? <><b>{changed.length} {changed.length === 1 ? 'modifica' : 'modifiche'}</b> da salvare · {changed.map((x) => FIELD_LABEL[x]).join(', ')}</> : 'In modifica · nessun cambiamento'}</span>
            <button type="button" className="btn" onClick={back} disabled={saving}>Annulla</button>
            <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={saving || (!isNew && !changed.length)}>{saving ? 'Salvo…' : isNew ? 'Crea la pagina' : 'Salva le modifiche'}</button>
          </div>
        </div>
      </WikiRoot>
    </>
  )
}
