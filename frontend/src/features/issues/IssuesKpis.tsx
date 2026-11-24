import * as React from 'react'
import { useTheme } from '@mui/material/styles'
import { api } from '@shared/api/client'
import { SegmentBar, ViewAsideLabel } from '../../ui/campo'

type Summary = {
  open_count: number
  in_progress_count: number
  waiting_count: number
  resolved_count: number
  closed_count: number
  active_count: number
  avg_days_to_close: number | null
  chart_buckets: { date: string | null; count: number }[]
  closed_buckets: { date: string | null; count: number }[]
}

export type IssueCounts = {
  overdue: number
  dueToday: number
  dueWeek: number
  mine: number
  unassigned: number
  byPriority: Record<'critical' | 'high' | 'medium' | 'low', number>
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const addDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d) }
/** Data limite della vista "Scadute": scadenza fino a ieri, issue non chiuse. */
// eslint-disable-next-line react-refresh/only-export-components
export const overdueBefore = () => addDays(-1)

const fmtDay = (s: string) => new Date(s).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' })

/** Ultimi 30 giorni, uno per giorno (i giorni senza eventi valgono 0). */
function daily(buckets: Summary['chart_buckets']) {
  const map = new Map(buckets.filter((b) => b.date).map((b) => [b.date!.slice(0, 10), b.count]))
  const out: { label: string; value: number }[] = []
  const d = new Date()
  d.setHours(12, 0, 0, 0)
  d.setDate(d.getDate() - 29)
  for (let i = 0; i < 30; i++) {
    const k = iso(d)
    out.push({ label: fmtDay(k), value: map.get(k) ?? 0 })
    d.setDate(d.getDate() + 1)
  }
  return out
}

async function count(params: Record<string, unknown>) {
  const r = await api.get('/issues/', { params: { ...params, page_size: 1 } })
  return Number((r.data as { count?: number })?.count ?? 0)
}

/** Conteggi per indicatori e schede, calcolati con l'elenco filtrato (nessuna API nuova). */
// eslint-disable-next-line react-refresh/only-export-components
export function useIssueCounts(reloadKey: number, meId?: number, areaListKey = '{}') {
  const [c, setC] = React.useState<IssueCounts | null>(null)
  React.useEffect(() => {
    let alive = true
    // Stesso perimetro dell'elenco (menu «Area»), passato come JSON per stabilità.
    const active = { hide_closed: true, ...(JSON.parse(areaListKey) as Record<string, unknown>) }
    Promise.all([
      count({ ...active, due_before: overdueBefore() }),
      count({ ...active, due_after: addDays(0), due_before: addDays(0) }),
      count({ ...active, due_after: addDays(1), due_before: addDays(7) }),
      meId ? count({ ...active, assigned_to: meId }) : Promise.resolve(0),
      count({ ...active, unassigned: true }),
      count({ ...active, priority: 'critical' }),
      count({ ...active, priority: 'high' }),
      count({ ...active, priority: 'medium' }),
      count({ ...active, priority: 'low' }),
    ]).then(([overdue, dueToday, dueWeek, mine, unassigned, critical, high, medium, low]) => {
      if (alive) setC({ overdue, dueToday, dueWeek, mine, unassigned, byPriority: { critical, high, medium, low } })
    }).catch(() => {})
    return () => { alive = false }
  }, [reloadKey, meId, areaListKey])
  return c
}

/** Riepilogo per le viste con i numeri: aperte negli ultimi 7 giorni, risolte negli ultimi 30, tempo medio. */
export type IssueSummary = { active: number; closedTotal: number; opened7: number; closed30: number; avgDays: number | null }

// eslint-disable-next-line react-refresh/only-export-components
export function useIssueSummary(reloadKey: number, summaryArea?: string) {
  const [s, setS] = React.useState<IssueSummary | null>(null)
  React.useEffect(() => {
    let alive = true
    api.get<Summary>('/issues/summary/', summaryArea ? { params: { area: summaryArea } } : undefined).then((r) => {
      const d = r.data
      const opened = daily(d.chart_buckets ?? [])
      const closed = daily(d.closed_buckets ?? [])
      if (alive) setS({
        active: d.active_count ?? 0,
        closedTotal: (d.resolved_count ?? 0) + (d.closed_count ?? 0),
        opened7: opened.slice(-7).reduce((a, b) => a + b.value, 0),
        closed30: closed.reduce((a, b) => a + b.value, 0),
        avgDays: d.avg_days_to_close,
      })
    }).catch(() => {})
    return () => { alive = false }
  }, [reloadKey, summaryArea])
  return s
}

/** Indicatore a destra delle viste: issue attive per priorità (clic filtra). */
export function IssuePriorityAside({ counts, priority, onPick }: { counts: IssueCounts | null; priority: string[]; onPick: (p: string) => void }) {
  const theme = useTheme()
  if (!counts) return null
  // Stessi colori delle etichette della priorità nella tabella.
  const col = { critical: theme.palette.error.main, high: theme.palette.warning.main, medium: theme.palette.info.main, low: theme.palette.archie.borderStrong }
  const prio = [
    { key: 'critical', color: col.critical, label: 'Critica', value: counts.byPriority.critical, display: String(counts.byPriority.critical) },
    { key: 'high', color: col.high, label: 'Alta', value: counts.byPriority.high, display: String(counts.byPriority.high) },
    { key: 'medium', color: col.medium, label: 'Media', value: counts.byPriority.medium, display: String(counts.byPriority.medium) },
    { key: 'low', color: col.low, label: 'Bassa', value: counts.byPriority.low, display: String(counts.byPriority.low) },
  ]
  const dimmed = priority.length ? new Set(prio.map((p) => p.key).filter((k) => !priority.includes(k))) : undefined
  return <><ViewAsideLabel>Attive per priorità</ViewAsideLabel><SegmentBar parts={prio} onPick={onPick} dimmed={dimmed} compact /></>
}
