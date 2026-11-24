import * as React from 'react'
import { Box, Tooltip } from '@mui/material'
import { api } from '@shared/api/client'
import { ViewAsideLabel } from '../../ui/campo'
import { dIt } from './customerUi'

export type CustomerSummary = {
  total: number
  sites: number
  inventories: number
  with_open_issues: number
  open_issues: number
  top_open_issues: { id: number; name: string; count: number } | null
  top_open_issues_list: { id: number; name: string; count: number }[]
  contracts_expiring: number
  expiring_days: number
  nearest_expiry: { id: number; name: string; date: string; title: string | null } | null
  expiring: { id: number; name: string; date: string; title: string | null; days: number }[]
  incomplete: number
  missing_vat: number
  missing_contact: number
  under_contract: number
  with_vpn: number
  growth: { month: string; count: number }[]
}

// eslint-disable-next-line react-refresh/only-export-components
export function useCustomerSummary(reloadKey: unknown) {
  const [data, setData] = React.useState<CustomerSummary | null>(null)
  React.useEffect(() => {
    let alive = true
    api.get<CustomerSummary>('/customers/summary/').then((r) => { if (alive) setData(r.data) }).catch(() => { if (alive) setData(null) })
    return () => { alive = false }
  }, [reloadKey])
  return data
}

const MONTHS = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic']
// eslint-disable-next-line react-refresh/only-export-components
export const monthLabel = (ym: string) => { const [y, m] = ym.split('-'); return `${MONTHS[Number(m) - 1]} ${y}` }

/** Prossimi N giorni come una linea: un punto per ogni contratto in scadenza. */
function ExpiryTrack({ items, days }: { items: CustomerSummary['expiring']; days: number }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mt: 0.75 }}>
      <Box sx={{ position: 'relative', height: 12, flex: 1 }}>
        <Box sx={{ position: 'absolute', left: 0, right: 0, top: 5, height: 2, borderRadius: 1, bgcolor: 'archie.neutralBg' }} />
        <Tooltip title="Oggi"><Box sx={{ position: 'absolute', left: 0, top: 0, width: 2, height: 12, borderRadius: 1, bgcolor: 'text.primary' }} /></Tooltip>
        {items.map((c) => (
          <Tooltip key={`${c.id}-${c.date}`} title={`${c.name}${c.title ? ` · ${c.title}` : ''} · scade il ${dIt(c.date)} (tra ${c.days} ${c.days === 1 ? 'giorno' : 'giorni'})`}>
            <Box component="span" aria-label={`${c.name}, scade il ${dIt(c.date)}`}
              sx={{ position: 'absolute', top: 1, left: `calc(${Math.min(100, Math.max(0, (c.days / days) * 100))}% - 5px)`, width: 10, height: 10, borderRadius: '50%',
                bgcolor: 'warning.main', border: '2px solid', borderColor: 'background.paper', transition: 'transform .12s', '&:hover': { transform: 'scale(1.3)' } }} />
          </Tooltip>
        ))}
      </Box>
      <Box component="span" sx={{ fontSize: 11, color: 'text.secondary', whiteSpace: 'nowrap' }}>{days} gg</Box>
    </Box>
  )
}

/** Indicatore a destra delle viste: i contratti in scadenza sulla linea dei prossimi giorni. */
export function CustomerExpiryAside({ summary: s }: { summary: CustomerSummary | null }) {
  if (!s) return null
  return (
    <>
      <ViewAsideLabel>Contratti in scadenza · {s.expiring_days} giorni</ViewAsideLabel>
      <ExpiryTrack items={s.expiring} days={s.expiring_days} />
      <Box component="span" sx={{ fontSize: 11.5, mt: 0.25, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', '& b': { color: 'text.primary', fontWeight: 650 } }}>
        {s.nearest_expiry ? <>il primo <b>{dIt(s.nearest_expiry.date)}</b> · {s.nearest_expiry.name}</> : 'nessuna scadenza vicina'}
      </Box>
    </>
  )
}
