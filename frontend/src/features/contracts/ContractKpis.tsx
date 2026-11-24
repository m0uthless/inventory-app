import * as React from 'react'
import { Box, ButtonBase } from '@mui/material'
import { api } from '@shared/api/client'
import { ViewAsideLabel } from '../../ui/campo'
import { dShort } from './contractModel'
import type { ExpiryState } from './types'

export type ContractStats = {
  active: number
  by_status: { bozza: number; attivo: number; chiuso: number }
  by_expiry: { ok: number; renew: number; expired: number }
  next_deadlines: { id: number; code: string; title: string; customer_name: string; end_date: string; reminder_date: string; expiry_state: ExpiryState }[]
  /** Solo con contracts.view_contract_value. */
  active_value?: string
}

// eslint-disable-next-line react-refresh/only-export-components
export function useContractStats(reloadKey: unknown, filters: Record<string, unknown>) {
  const [data, setData] = React.useState<ContractStats | null>(null)
  const key = JSON.stringify(filters)
  React.useEffect(() => {
    let alive = true
    api.get<ContractStats>('/contracts/stats/', { params: JSON.parse(key) })
      .then((r) => { if (alive) setData(r.data) })
      .catch(() => { if (alive) setData(null) })
    return () => { alive = false }
  }, [reloadKey, key])
  return data
}

type Props = {
  stats: ContractStats | null
  view: string
  onView: (key: string) => void
  onOpen: (id: number) => void
}

/** Indicatori della pagina Contratti (DESIGN.md › KPI strip). */
/** Indicatore a destra delle viste: le prossime due scadenze (clic apre il contratto). */
export function ContractDeadlinesAside({ stats: s, onOpen }: { stats: Props['stats']; onOpen: (id: number) => void }) {
  if (!s) return null
  return (
    <>
      <ViewAsideLabel>Prossime scadenze</ViewAsideLabel>
      {s.next_deadlines.length ? s.next_deadlines.slice(0, 2).map((d) => (
        <ButtonBase key={d.id} onClick={() => onOpen(d.id)} title={`${d.code} · ${d.title}`} sx={{
          display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', gap: 1, alignItems: 'baseline', justifyItems: 'start', textAlign: 'left',
          fontSize: 11.5, lineHeight: '17px', borderRadius: '4px', '&:hover': { color: 'text.primary' }, '&.Mui-focusVisible': { boxShadow: (t) => t.palette.archie.focusRing },
        }}>
          <Box component="span" sx={{ minWidth: 0, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}><Box component="b" sx={{ color: 'text.primary', fontWeight: 600 }}>{d.customer_name}</Box> · {d.title}</Box>
          <Box component="span" sx={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', color: d.expiry_state === 'renew' ? 'warning.main' : 'text.secondary', fontWeight: d.expiry_state === 'renew' ? 600 : 400 }}>{dShort(d.end_date)}</Box>
        </ButtonBase>
      )) : <Box component="span" sx={{ fontSize: 11.5 }}>Nessuna scadenza in arrivo.</Box>}
    </>
  )
}
