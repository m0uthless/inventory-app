import * as React from 'react'
import { Box, ButtonBase, Menu, MenuItem } from '@mui/material'
import { keyframes } from '@mui/system'
import { CampoIcon } from '../../ui/campo'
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



/** Variazione in percentuale, con il segno (+12,4% / −3,1%). */
const fmtPct = (n: number) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toLocaleString('it-IT', { maximumFractionDigits: 1 })}%`

type YearRow = { year: number; total: number; pct: number | null }

/** Totali degli ultimi anni per il menu dell'anno (stessi filtri tipo/area dell'elenco), letti quando si apre. */
function useYearRows(open: boolean, years: number[], kind: string | null, areaChoice: MtAreaChoice) {
  const [rows, setRows] = React.useState<YearRow[] | null>(null)
  const key = years.join(',')
  React.useEffect(() => { setRows(null) }, [key, kind, areaChoice])
  React.useEffect(() => {
    if (!open || rows) return
    let alive = true
    Promise.all(key.split(',').map(Number).map((y) =>
      api.get<PurchaseOrderSummary>('/purchase-order-entries/summary/', { params: { year: y, ...(kind ? { kind } : {}), ...mtAreaParams(areaChoice) } })
        .then((r) => ({ year: y, total: Number(r.data.total_amount) || 0, pct: r.data.yoy_delta_pct ?? null }))
        .catch(() => ({ year: y, total: 0, pct: null })),
    )).then((all) => { if (alive) setRows(all) })
    return () => { alive = false }
  }, [open, rows, key, kind, areaChoice])
  return rows
}

/**
 * Widget dell'anno a destra delle viste (anteprima pov-base, proposta E con «Menu degli anni»):
 * l'anno è un menu con il totale e la variazione di ogni anno; accanto il valore dell'anno,
 * la variazione e la differenza in euro sull'anno prima, e sullo sfondo l'andamento cumulato
 * mese per mese (pieno l'anno scelto, tratteggiato l'anno prima).
 */
export function PoYearWidget({ year, onYear, summary, stats, prevStats, kind, areaChoice }: {
  year: number
  onYear: (y: number) => void
  summary: PurchaseOrderSummary | null
  stats: PoYearStats | null
  prevStats: PoYearStats | null
  kind: string | null
  areaChoice: MtAreaChoice
}) {
  const [anchor, setAnchor] = React.useState<HTMLElement | null>(null)
  const thisYear = new Date().getFullYear()
  const years = React.useMemo(() => {
    const list = [0, 1, 2, 3, 4].map((k) => thisYear - k)
    return list.includes(year) ? list : [year, ...list]
  }, [thisYear, year])
  const yearRows = useYearRows(Boolean(anchor), years, kind, areaChoice)
  const total = summary ? Number(summary.total_amount) || 0 : null
  const prev = summary?.previous_year_amount != null ? Number(summary.previous_year_amount) : null
  const diff = total != null && prev != null ? total - prev : null
  const pct = summary?.yoy_delta_pct ?? (diff != null && prev ? (diff / prev) * 100 : null)
  const up = diff == null || diff >= 0
  const tone = up ? 'success' : 'error'

  // Andamento: cumulato mese per mese, scalato sul massimo dei due anni.
  const cur = stats?.monthlyCumulative ?? []
  const old = prevStats?.monthlyCumulative ?? []
  const max = Math.max(1, ...cur, ...old)
  const W = 170, H = 40
  const pts = (arr: number[]) => arr.map((v, k) => `${((k / 11) * W).toFixed(1)},${(H - (v / max) * (H - 4) - 1).toFixed(1)}`)
  const c = pts(cur)
  const last = c.length ? c[c.length - 1].split(',') : null

  return (
    <Box sx={{ position: 'relative', display: 'grid', gap: '2px', minWidth: 230, py: '2px', isolation: 'isolate' }} title={`Cumulato ${year}${old.length ? ` contro ${year - 1} (tratteggiato)` : ''}`}>
      <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1.25, whiteSpace: 'nowrap' }}>
        <ButtonBase aria-haspopup="menu" aria-expanded={Boolean(anchor)} aria-label={`Anno ${year}: cambia anno`} onClick={(e) => setAnchor(e.currentTarget)} sx={{
          gap: '3px', px: '2px', fontSize: 18, fontWeight: 650, letterSpacing: '-0.02em', lineHeight: 1.15, color: 'primary.main', fontVariantNumeric: 'tabular-nums',
          borderBottom: '1.5px dashed', borderColor: (t) => `color-mix(in srgb, ${t.palette.primary.main} 45%, transparent)`, borderRadius: 0,
          '&:hover': { borderBottomStyle: 'solid' }, '&.Mui-focusVisible': { boxShadow: (t) => t.palette.archie.focusRing, borderRadius: '4px' },
        }}>
          {year}<CampoIcon name="chevD" size={14} bold />
        </ButtonBase>
        <Box component="span" sx={{ fontSize: 18, fontWeight: 650, letterSpacing: '-0.02em', color: 'text.primary', fontVariantNumeric: 'tabular-nums' }}>{total != null ? eurK(total) : '—'}</Box>
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, whiteSpace: 'nowrap', fontSize: 11.5, color: 'text.secondary', minHeight: 18 }}>
        {diff == null || pct == null ? (summary ? <span>nessun dato per il {year - 1}</span> : null) : (
          <>
            <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '3px', height: 18, px: 0.75, borderRadius: 9, fontSize: 11, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: `${tone}.main`, bgcolor: `${tone}.light` }}>
              <CampoIcon name={up ? 'trendUp' : 'trendDown'} size={11} bold />{fmtPct(pct)}
            </Box>
            <Box component="span" sx={{ fontWeight: 650, fontVariantNumeric: 'tabular-nums', color: `${tone}.main` }}>{up ? '+' : '−'}{eurK(Math.abs(diff))}</Box>
            <span>sul {year - 1}</span>
          </>
        )}
      </Box>
      {cur.length > 1 && last ? (
        <Box component="svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden sx={{
          position: 'absolute', right: 0, bottom: -4, width: '58%', height: 40, zIndex: -1, overflow: 'visible',
          // Sfuma verso sinistra: la linea resta dietro al valore senza passare sopra le scritte.
          maskImage: 'linear-gradient(90deg, transparent 0, transparent 30%, #000 75%)', WebkitMaskImage: 'linear-gradient(90deg, transparent 0, transparent 30%, #000 75%)',
          '& .prev': { fill: 'none', stroke: (t) => t.palette.archie.borderStrong, strokeWidth: 1.2, strokeDasharray: '3 3' },
          '& .area': { fill: (t) => t.palette.primary.main, opacity: 0.12 },
          '& .cur': { fill: 'none', stroke: (t) => t.palette.primary.main, strokeWidth: 1.8, opacity: 0.8, strokeLinejoin: 'round', strokeDasharray: 400, animation: `${draw} 1.1s cubic-bezier(.2,.8,.2,1) both` },
          '& circle': { fill: (t) => t.palette.primary.main },
          '@media (prefers-reduced-motion: reduce)': { '& .cur': { animation: 'none' } },
        }}>
          {old.length > 1 ? <polyline className="prev" points={pts(old).join(' ')} /> : null}
          <path className="area" d={`M0,${H} L${c.join(' L')} L${last[0]},${H}Z`} />
          <polyline className="cur" points={c.join(' ')} />
          <circle cx={last[0]} cy={last[1]} r={2.5} />
        </Box>
      ) : null}
      <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)} slotProps={{ paper: { sx: { minWidth: 250, mt: 0.5 } } }}>
        {years.map((y) => {
          const r = yearRows?.find((x) => x.year === y)
          return (
            <MenuItem key={y} selected={y === year} onClick={() => { setAnchor(null); if (y !== year) onYear(y) }}
              sx={{ display: 'grid', gridTemplateColumns: '44px 1fr auto', gap: 1.25, fontSize: 13, fontVariantNumeric: 'tabular-nums' }}>
              <b>{y}</b>
              <Box component="span" sx={{ color: 'text.secondary', fontSize: 12 }}>{r ? eurK(r.total) : '…'}</Box>
              <Box component="span" sx={{ fontSize: 12, fontWeight: 650, color: r?.pct == null ? 'text.disabled' : r.pct >= 0 ? 'success.main' : 'error.main' }}>{r?.pct == null ? '—' : fmtPct(r.pct)}</Box>
            </MenuItem>
          )
        })}
      </Menu>
    </Box>
  )
}

const draw = keyframes`from { stroke-dashoffset: 400; } to { stroke-dashoffset: 0; }`

