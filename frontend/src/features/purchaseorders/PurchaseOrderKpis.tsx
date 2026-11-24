import * as React from 'react'
import { SegmentBar, ViewAsideLabel } from '../../ui/campo'
import { api } from '@shared/api/client'
import { mtAreaParams, type MtAreaChoice } from '../maintenance/areaChoice'
import type { PurchaseOrderStatus, PurchaseOrderSummary } from './types'

/** Statistiche dell'anno dal `summary` del server (stessi filtri anno/tipo della lista). */
export type PoYearStats = {
  byStatus: Record<PurchaseOrderStatus, { n: number; amount: number }>
  oldestSentDays: number | null
  monthlyCumulative: number[]
}

const EMPTY = (): PoYearStats['byStatus'] => ({
  inserito: { n: 0, amount: 0 }, inviato: { n: 0, amount: 0 }, ricevuto: { n: 0, amount: 0 }, fatturato: { n: 0, amount: 0 },
})

/** € 61.750 — formato compatto per gli indicatori (la tabella usa i centesimi). */
// eslint-disable-next-line react-refresh/only-export-components
export const eurK = (n: number) => `€ ${new Intl.NumberFormat('it-IT', { useGrouping: 'always', maximumFractionDigits: 0 } as unknown as Intl.NumberFormatOptions).format(Math.round(n))}`

// eslint-disable-next-line react-refresh/only-export-components
export function usePoYearStats(year: number, kind: string | null, reloadKey: unknown, areaChoice: MtAreaChoice = 'all') {
  const [stats, setStats] = React.useState<PoYearStats | null>(null)
  React.useEffect(() => {
    let alive = true
    ;(async () => {
      // Calcolato dal server (`summary`): niente più lettura di tutte le righe dell'anno.
      type Summary = { by_status: Record<PurchaseOrderStatus, { count: number; amount: string }>; monthly_amount: string[]; oldest_sent_days: number | null }
      const { data } = await api.get<Summary>('/purchase-order-entries/summary/', { params: { year, ...(kind ? { kind } : {}), ...mtAreaParams(areaChoice) } })
      const byStatus = EMPTY()
      for (const st of Object.keys(byStatus) as PurchaseOrderStatus[]) {
        const v = data.by_status?.[st]
        if (v) byStatus[st] = { n: v.count, amount: Number(v.amount) || 0 }
      }
      const monthly = (data.monthly_amount ?? []).map((x) => Number(x) || 0)
      const oldest = data.oldest_sent_days
      const lastMonth = year === new Date().getFullYear() ? new Date().getMonth() : 11
      const cum: number[] = []
      monthly.slice(0, lastMonth + 1).reduce((acc, v) => { cum.push(acc + v); return acc + v }, 0)
      if (alive) setStats({ byStatus, oldestSentDays: oldest, monthlyCumulative: cum })
    })().catch(() => { if (alive) setStats(null) })
    return () => { alive = false }
  }, [year, kind, reloadKey, areaChoice])
  return stats
}

const pct = (n: number) => `${n > 0 ? '+' : ''}${n.toLocaleString('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`

type Props = {
  year: number
  summary: PurchaseOrderSummary | null
  stats: PoYearStats | null
  loading: boolean
  view?: string
  onView?: (key: string) => void
}

/** Indicatori Purchase Order (DESIGN.md › KPI strip). */
/** Indicatore a destra delle viste: avanzamento dell'anno per stato, con il confronto con l'anno prima. */
export function PurchaseOrderProgressAside({ year, summary, stats, onView }: Pick<Props, 'year' | 'summary' | 'stats' | 'onView'>) {
  const s = stats?.byStatus
  if (!s) return null
  const total = s.inserito.amount + s.inviato.amount + s.ricevuto.amount + s.fatturato.amount
  const parts = (['inserito', 'inviato', 'ricevuto', 'fatturato'] as const).map((k) => ({
    key: k, label: { inserito: 'Inserito', inviato: 'Inviato', ricevuto: 'Ricevuto', fatturato: 'Fatturato' }[k],
    value: s[k].amount, display: total ? `${Math.round((s[k].amount / total) * 100)}%` : '0%',
  }))
  const d = summary?.yoy_delta_pct ?? null
  return (
    <>
      <ViewAsideLabel>Avanzamento {year} · <b>{eurK(total)}</b>{d != null && summary?.previous_year != null ? <> · {d >= 0 ? '↑' : '↓'} {pct(Math.abs(d)).replace('+', '')} sul {summary.previous_year}</> : null}</ViewAsideLabel>
      <SegmentBar compact parts={parts} onPick={(k) => onView?.({ inserito: 'send', inviato: 'wait', ricevuto: 'inv', fatturato: 'done' }[k as PurchaseOrderStatus])} />
    </>
  )
}
