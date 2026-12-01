import * as React from 'react'
import { Box, Tooltip, Typography } from '@mui/material'
import { DAY, durText } from './recordTime'

/*
 * Card «Tempo» delle finestre di lavoro (issue, task, poi PO, contratti…): la barra dall'apertura a oggi
 * con la scadenza (`TimeBar`, la parte sempre visibile) e le tappe che si aprono dalla freccia (`Milestones`).
 */

export type Milestone = { at: number; title: string; sub: string; tone?: 'error' | 'success' | 'now' }

/** Elenco delle tappe in ordine di tempo. */
export function Milestones({ items }: { items: Milestone[] }) {
  const list = [...items].sort((a, b) => a.at - b.at)
  return (
    <Box component="ol" aria-label="Tappe" sx={{ listStyle: 'none', m: 0, p: '16px 0 0', display: 'grid' }}>
      {list.map((it, i) => (
        <Box component="li" key={`${it.title}-${i}`} sx={{
          position: 'relative', display: 'grid', gridTemplateColumns: '12px 1fr', gap: 1.25, pb: i < list.length - 1 ? 1.25 : 0,
          '&::after': i < list.length - 1 ? { content: '""', position: 'absolute', left: 5, top: 16, bottom: 0, width: 2, borderRadius: 1, bgcolor: 'archie.borderStrong' } : undefined,
        }}>
          <Box component="span" sx={{
            width: 12, height: 12, mt: '3px', borderRadius: '50%',
            bgcolor: it.tone === 'now' ? 'background.paper' : it.tone === 'error' ? 'error.main' : it.tone === 'success' ? 'success.main' : 'primary.main',
            border: it.tone === 'now' ? '2px solid' : 0, borderColor: 'text.secondary',
          }} />
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: 12.5, fontWeight: 600, color: it.tone === 'error' ? 'error.main' : 'text.primary' }}>{it.title}</Typography>
            <Typography sx={{ fontSize: 11.5, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{it.sub}</Typography>
          </Box>
        </Box>
      ))}
    </Box>
  )
}

export type TimeMark = { key: React.Key; at: number; tip: React.ReactNode }

/**
 * Barra del tempo: da `start` a `end` (chiusura; assente = ancora aperto, con la linea di oggi) e la tacca della scadenza.
 * Testi e tono li decide la finestra: `head` («Aperta da»), `badge` («Scade tra 2 giorni»), `tone` (rosso = scaduto).
 */
export function TimeBar({ ariaLabel, start, end, due, head, badge, tone, nowLabel = 'OGGI', marks, startTip, footStart, footEnd }: {
  ariaLabel: string
  start: number
  end?: number | null
  due?: number | null
  head: string
  badge: React.ReactNode
  tone?: 'error' | 'warning' | null
  nowLabel?: string
  marks?: TimeMark[]
  startTip?: React.ReactNode
  footStart: React.ReactNode
  footEnd?: React.ReactNode
}) {
  const [now] = React.useState(() => Date.now())
  const closed = end != null
  const stop = end ?? now
  const span = Math.max((due && due > stop ? due : stop + Math.max((stop - start) * 0.25, DAY / 2)) - start, 1)
  const pos = (t: number) => Math.max(0, Math.min(100, ((t - start) / span) * 100))
  const startDot = <Box sx={{ position: 'absolute', top: 5, left: 0, width: 12, height: 12, ml: '-6px', borderRadius: '50%', bgcolor: 'primary.main', border: '2px solid', borderColor: 'background.paper', boxShadow: (t) => `0 0 0 1px ${t.palette.primary.main}` }} />
  return (
    <Box component="section" aria-label={ariaLabel}>
      <Box sx={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 1.5 }}>
        <Box>
          <Typography component="span" sx={{ display: 'block', fontSize: 11, color: 'text.secondary' }}>{head}</Typography>
          <Typography component="b" sx={{ fontSize: 18, fontWeight: 650, letterSpacing: '-0.01em', fontVariantNumeric: 'tabular-nums' }}>{durText(stop - start)}</Typography>
        </Box>
        <Box component="span" sx={{ fontSize: 11, fontWeight: 600, px: 0.75, py: '1px', borderRadius: '5px', whiteSpace: 'nowrap', bgcolor: tone ? `${tone}.light` : 'archie.neutralBg', color: tone ? `${tone}.main` : 'text.secondary' }}>{badge}</Box>
      </Box>
      <Box sx={{ position: 'relative', height: 22, mt: 2, mx: 0.75 }}>
        <Box sx={{ position: 'absolute', left: 0, right: 0, top: 10, height: 2, background: (t) => `repeating-linear-gradient(90deg, ${t.palette.archie.borderStrong} 0 4px, transparent 4px 8px)` }} />
        <Box sx={{ position: 'absolute', left: 0, top: 9, height: 4, borderRadius: 2, width: `${pos(stop)}%`, bgcolor: tone === 'error' ? 'error.main' : 'primary.main' }} />
        {startTip ? <Tooltip title={startTip}>{startDot}</Tooltip> : startDot}
        {(marks ?? []).filter((m) => m.at >= start && m.at <= stop).map((m) => (
          <Tooltip key={m.key} title={m.tip}>
            <Box sx={{ position: 'absolute', top: 6, left: `${pos(m.at)}%`, width: 10, height: 10, ml: '-5px', borderRadius: '50%', bgcolor: 'primary.main', border: '2px solid', borderColor: 'background.paper', boxShadow: (th) => `0 0 0 1px ${th.palette.primary.main}`, cursor: 'default' }} />
          </Tooltip>
        ))}
        {!closed ? (
          <Box sx={{ position: 'absolute', top: 0, bottom: 0, width: 2, ml: '-1px', left: `${pos(now)}%`, bgcolor: 'text.primary', borderRadius: 1 }}>
            <Box component="span" sx={{
              position: 'absolute', top: -15, fontSize: 10, fontWeight: 650, letterSpacing: '0.06em', color: 'text.primary',
              ...(pos(now) > 88 ? { right: 4 } : pos(now) < 8 ? { left: 4 } : { left: '50%', transform: 'translateX(-50%)' }),
            }}>{nowLabel}</Box>
          </Box>
        ) : null}
        {due != null ? <Box sx={{ position: 'absolute', top: 3, height: 16, width: 2, ml: '-1px', left: `${pos(due)}%`, bgcolor: 'text.secondary', borderRadius: 1 }} /> : null}
      </Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
        <span>{footStart}</span>
        <span>{footEnd ?? ''}</span>
      </Box>
    </Box>
  )
}
