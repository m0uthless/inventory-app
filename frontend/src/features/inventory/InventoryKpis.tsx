import * as React from 'react'
import { api } from '@shared/api/client'

export type InventorySummary = {
  total: number
  customers: number
  in_use: number
  retired: number
  to_install: number
  maintenance: number
  repair: number
  not_operational: number
  with_issue: number
  incomplete: number
  missing_site: number
  missing_ip: number
  issue_priority: Record<'critical' | 'high' | 'medium' | 'low', number>
  by_type: { id: number; key: string; label: string; count: number }[]
  growth: { month: string; count: number }[]
}

export function useInventorySummary(reloadKey: unknown) {
  const [data, setData] = React.useState<InventorySummary | null>(null)
  React.useEffect(() => {
    let alive = true
    api.get<InventorySummary>('/inventories/summary/').then((r) => { if (alive) setData(r.data) }).catch(() => { if (alive) setData(null) })
    return () => { alive = false }
  }, [reloadKey])
  return data
}

