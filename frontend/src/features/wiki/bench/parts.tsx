import * as React from 'react'
import { useTheme } from '@mui/material/styles'
import { copyToClipboard } from '@shared/utils/clipboard'
import { useToast } from '@shared/ui/toast'
import { CampoIcon } from '../../../ui/campo'
import { KIND, LANG_LABEL, benchVars, type PageStructure, type WikiPageDetail } from './model'
import './bench.css'

/** Contenitore della Wiki nuova: porta i colori del tema alle classi di bench.css. */
export function WikiRoot({ children, className, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  const t = useTheme()
  return <div {...rest} className={`wb${className ? ` ${className}` : ''}`} style={{ ...benchVars(t), ...rest.style }}>{children}</div>
}

/** «Copia» con il segno di fatto per un momento; `dark` per i blocchi di codice. */
export function CopyButton({ text, label = 'Copia', say = 'Copiato negli appunti', dark, onCopied }: {
  text: string; label?: string; say?: string; dark?: boolean; onCopied?: () => void
}) {
  const toast = useToast()
  const [done, setDone] = React.useState(false)
  React.useEffect(() => {
    if (!done) return
    const id = window.setTimeout(() => setDone(false), 1400)
    return () => window.clearTimeout(id)
  }, [done])
  return (
    <button type="button" className={`${dark ? 'copy' : 'copy-l'}${done ? ' done' : ''}`} onClick={(e) => {
      e.stopPropagation()
      void copyToClipboard(text).then(() => { setDone(true); toast.success(say); onCopied?.() })
    }}>
      <CampoIcon name={done ? 'check' : 'copy'} size={14} />{done ? 'Copiato' : label}
    </button>
  )
}

/** Passi da spuntare: le spunte restano a chi legge (nella issue si salvano con la Procedura). */
export function Steps({ items }: { items: string[] }) {
  const [done, setDone] = React.useState<Set<number>>(new Set())
  React.useEffect(() => { setDone(new Set()) }, [items])
  return (
    <ol className="steps">
      {items.map((s, i) => (
        <li key={`${i}-${s}`} className={done.has(i) ? 'done' : undefined}>
          <button type="button" className="ck" role="checkbox" aria-checked={done.has(i)} aria-label={`Passo ${i + 1}: ${s}`}
            onClick={() => setDone((d) => { const n = new Set(d); if (n.has(i)) n.delete(i); else n.add(i); return n })} />
          <span className="tx">{s}</span>
        </li>
      ))}
    </ol>
  )
}

export function CodeBlock({ label, body, onCopied }: { label: React.ReactNode; body: string; onCopied?: () => void }) {
  return (
    <div className="code">
      <div className="ch"><CampoIcon name="terminal" size={13} />{label}<CopyButton dark text={body} say="Comando copiato" onCopied={onCopied} /></div>
      <pre>{body}</pre>
    </div>
  )
}

/**
 * Corpo di una pagina a modello (errore noto, procedura, checklist). La pagina libera
 * mostra invece il suo HTML già sanificato dal server (vedi PageWindow).
 */
export function StructuredBody({ page, s, queries }: {
  page: WikiPageDetail
  s: PageStructure
  queries?: React.ReactNode
}) {
  return (
    <>
      {page.kind === 'errore' && s.error_message ? (
        <div className="errmsg"><span className="l">Messaggio di errore</span><code>{s.error_message}</code><CopyButton text={s.error_message} say="Messaggio copiato" /></div>
      ) : null}
      {page.summary ? <p className="lead-q">{page.summary}</p> : null}
      {s.warning ? <div className="note"><CampoIcon name="warning" size={16} /><div><b>Prima di tutto</b>{s.warning}</div></div> : null}
      {page.kind === 'errore' && s.cause ? <><h2 id="sec-cause">Perché succede</h2><p style={{ whiteSpace: 'pre-wrap' }}>{s.cause}</p></> : null}
      {page.kind === 'procedura' && s.prereq ? <><h2 id="sec-prereq">Prima di iniziare</h2><p style={{ whiteSpace: 'pre-wrap' }}>{s.prereq}</p></> : null}
      {s.steps?.length ? <><h2 id="sec-steps">{KIND[page.kind].steps}</h2><Steps items={s.steps} /></> : null}
      {s.commands?.length ? (
        <>
          <h2 id="sec-cmd">Comandi</h2>
          {s.commands.map((c, i) => <CodeBlock key={i} label={<>{LANG_LABEL[c.lang]}{c.label ? ` · ${c.label}` : ''}</>} body={c.body} />)}
        </>
      ) : null}
      {queries}
      {s.notes ? <><h2 id="sec-notes">Note</h2><p style={{ whiteSpace: 'pre-wrap' }}>{s.notes}</p></> : null}
    </>
  )
}
