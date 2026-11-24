import * as React from 'react'
import { Box } from '@mui/material'
import { api } from '@shared/api/client'
import { Meter, ViewAsideLabel } from '../../ui/campo'
import { dShort } from '../contracts/contractModel'
import type { TodoStats } from './mtModel'

// eslint-disable-next-line react-refresh/only-export-components
export function useTodoStats(reloadKey: unknown, filters: Record<string, unknown>) {
  const [data, setData] = React.useState<TodoStats | null>(null)
  const key = JSON.stringify(filters)
  React.useEffect(() => {
    let alive = true
    api.get<TodoStats>('/maintenance-plans/todo-stats/', { params: JSON.parse(key) })
      .then((r) => { if (alive) setData(r.data) })
      .catch(() => { if (alive) setData(null) })
    return () => { alive = false }
  }, [reloadKey, key])
  return data
}

const MONTH = () => new Date().toLocaleDateString('it-IT', { month: 'long' })

/** Data breve «25 nov» della prima scadenza nei prossimi 30 giorni. */
// eslint-disable-next-line react-refresh/only-export-components
export const firstNext30 = (s: TodoStats | null) => (s?.first_next30 ? dShort(s.first_next30).replace(/ \d{4}$/, '') : null)

/** Indicatore a destra delle viste: copertura dei piani attivi nel ciclo. */
export function MaintenanceCoverageAside({ stats: s }: { stats: TodoStats | null }) {
  if (!s) return null
  const pct = s.coverage.total ? Math.round((s.coverage.done / s.coverage.total) * 100) : 0
  return (
    <>
      <ViewAsideLabel>Copertura dei piani attivi · <b>{pct}%</b></ViewAsideLabel>
      <Box sx={{ my: '-2px' }}><Meter value={pct} label="Manutenzioni eseguite nel ciclo" /></Box>
      <Box component="span" sx={{ fontSize: 11.5, whiteSpace: 'nowrap', '& b': { color: 'text.primary', fontWeight: 650 } }}>
        <b>{s.coverage.done}</b> di {s.coverage.total} · <b>{s.events_this_month}</b> rapportini a {MONTH()} · <b>{s.follow_up}</b> KO o parziali
      </Box>
    </>
  )
}
