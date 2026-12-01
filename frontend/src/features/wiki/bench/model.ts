import type * as React from 'react'
import type { Theme } from '@mui/material/styles'

/*
 * Wiki nuova · «Banco di lavoro» (anteprima design-previews/wiki-nuova/a-banco.html, con Pagina V2 e Modifica V2).
 * Tipi, conti e colori comuni a banco, finestra della pagina, modifica, query e salute.
 */

export type PageKind = 'errore' | 'procedura' | 'checklist' | 'libera'

export type CommandBlock = { label: string; lang: 'bash' | 'powershell' | 'sql' | 'text'; body: string }

export type PageStructure = {
  error_message?: string
  cause?: string
  prereq?: string
  warning?: string
  steps?: string[]
  commands?: CommandBlock[]
  notes?: string
  query_ids?: number[]
}

export type WikiPageDetail = {
  id: number
  kb_code?: string | null
  title: string
  slug: string
  category?: number | null
  category_name?: string | null
  system?: number | null
  system_name?: string | null
  summary?: string | null
  tags?: string[] | null
  content_markdown: string
  kind: PageKind
  structure: PageStructure
  is_published: boolean
  view_count?: number
  average_rating?: number | null
  rating_count?: number
  current_user_rating?: number | null
  is_favorite?: boolean
  attachment_count?: number
  created_by_username?: string | null
  updated_by_username?: string | null
  created_at?: string
  updated_at?: string
}

export type WikiPageRow = Pick<WikiPageDetail, 'id' | 'kb_code' | 'title' | 'category' | 'category_name' | 'system' | 'system_name' | 'summary' | 'kind' | 'is_published' | 'view_count' | 'updated_at' | 'is_favorite'>
export type WikiSystem = { id: number; name: string; description?: string; sort_order?: number }
export type WikiCategory = { id: number; name: string; description?: string | null; sort_order?: number }
export type WikiQuery = {
  id: number; title: string; body: string; description?: string | null; tags?: string[] | null; use_count: number
  language?: number | null; language_key?: string | null; language_label?: string | null
  created_by_username?: string | null; updated_at?: string
}
export type WikiLanguage = { id: number; key: string; label: string }

export type RecentVisit = { id: number; title: string; kb_code?: string; kind: PageKind; category_name?: string | null; section: string; visited_at: string }
export type ChangeItem = { kind: 'create' | 'update'; page_id: number; title: string; by: string | null; at: string }
export type SearchResult = {
  q: string
  sections: { page_id: number; page_title: string; kb_code: string; kind: PageKind; section: string; snippet: string }[]
  pages: { id: number; title: string; kb_code: string; kind: PageKind; view_count: number; category_name: string | null; updated_at: string; snippet: string }[]
  queries: { id: number; title: string; body: string; use_count: number; language_label: string | null; language_key: string | null }[]
  total: number
}
export type PageUsage = { resolved_count: number; last_used_at: string | null; open: { id: number; title: string; status: string; status_label: string; customer_name: string | null }[] }
export type WikiHealth = {
  published: number; drafts: number; searches: number; found_rate: number | null; to_review: number
  misses: { query: string; count: number }[]
  review: ({ id: number; title: string; kb_code: string; reason: 'stale'; months: number; view_count: number } | { id: number; title: string; kb_code: string; reason: 'low_rating'; rating: number; votes: number })[]
  top: { id: number; title: string; kb_code: string; view_count: number }[]
}

export const KIND: Record<PageKind, { label: string; hint: string; icon: 'warning' | 'task' | 'checkCircle' | 'file'; steps: string }> = {
  errore: { label: 'Errore noto', hint: 'Un messaggio o un sintomo e come si risolve', icon: 'warning', steps: 'Come si risolve' },
  procedura: { label: 'Procedura', hint: 'Un intervento programmato, passo per passo', icon: 'task', steps: 'Procedura' },
  checklist: { label: 'Checklist', hint: 'Controlli da spuntare con il reparto', icon: 'checkCircle', steps: 'Controlli' },
  libera: { label: 'Pagina libera', hint: 'Architettura, note, tutto il resto', icon: 'file', steps: 'Passi' },
}

export const LANG_LABEL: Record<CommandBlock['lang'], string> = { bash: 'Bash', powershell: 'PowerShell', sql: 'SQL', text: 'Testo' }

/** Tono dell'etichetta del linguaggio di una query (dato, non decorazione: un colore per famiglia). */
export function langTone(key?: string | null): 'sql' | 'ps' | 'sh' | '' {
  const k = (key ?? '').toLowerCase()
  if (k.includes('sql') || k.includes('oracle')) return 'sql'
  if (k.includes('power') || k === 'ps') return 'ps'
  if (k.includes('bash') || k.includes('sh')) return 'sh'
  return ''
}

/** Parametri «:nome» nel testo di una query, nell'ordine in cui compaiono. */
export function queryParams(body: string): string[] {
  const out: string[] = []
  for (const m of body.matchAll(/(?<![:\w]):([a-zA-Z_][\w]*)/g)) if (!out.includes(m[1])) out.push(m[1])
  return out
}

/** Sostituisce i parametri compilati (i vuoti restano «:nome»). */
export function fillParams(body: string, values: Record<string, string>): string {
  return body.replace(/(?<![:\w]):([a-zA-Z_][\w]*)/g, (all, name: string) => (values[name]?.trim() ? values[name].trim() : all))
}

export const dIt = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }) : '')
export const dItY = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' }) : '')

/** «2 ore fa», «ieri», «24 nov». */
export function ago(iso?: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  const min = Math.round((Date.now() - d.getTime()) / 60000)
  if (min < 1) return 'adesso'
  if (min < 60) return `${min} min fa`
  const h = Math.round(min / 60)
  if (h < 24 && d.getDate() === new Date().getDate()) return `${h} ${h === 1 ? 'ora' : 'ore'} fa`
  const yest = new Date(); yest.setDate(yest.getDate() - 1)
  if (d.toDateString() === yest.toDateString()) return 'ieri'
  return dIt(iso)
}

/** Variabili CSS della Wiki, tutte dal tema (bench.css le usa con var()). */
export function benchVars(t: Theme): React.CSSProperties {
  const a = t.palette.archie
  const dark = t.palette.mode === 'dark'
  return {
    ['--primary' as string]: t.palette.primary.main,
    ['--primary-ink' as string]: t.palette.primary.contrastText,
    ['--ink' as string]: t.palette.text.primary,
    ['--muted' as string]: t.palette.text.secondary,
    ['--faint' as string]: a.textFaint,
    ['--line' as string]: t.palette.divider,
    ['--line-strong' as string]: a.borderStrong,
    ['--paper' as string]: t.palette.background.paper,
    ['--paper-2' as string]: a.surface2,
    ['--canvas' as string]: t.palette.background.default,
    ['--field' as string]: a.field,
    ['--field-line' as string]: a.fieldLine,
    ['--neutral' as string]: a.neutralBg,
    ['--warning' as string]: t.palette.warning.main,
    ['--warning-bg' as string]: t.palette.warning.light,
    ['--success' as string]: t.palette.success.main,
    ['--success-bg' as string]: t.palette.success.light,
    ['--info' as string]: t.palette.info.main,
    ['--info-bg' as string]: t.palette.info.light,
    ['--error' as string]: t.palette.error.main,
    ['--error-bg' as string]: t.palette.error.light,
    ['--focus' as string]: a.focusRing,
    ['--seq-3' as string]: a.seq[2],
    ['--mark' as string]: dark ? '#4a3a12' : '#fbe7b0',
    ['--code-bg' as string]: dark ? '#0b1110' : '#15201e',
    ['--code-line' as string]: dark ? '#1f2a28' : '#26332f',
  }
}
