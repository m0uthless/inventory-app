import * as React from 'react'
import { api } from '@shared/api/client'

export type SiteSummary = {
  total: number
  customers: number
  inventories: number
  with_open_issues: number
  open_issues: number
  without_inventories: number
  incomplete: number
  missing_address: number
  missing_contact: number
  top_open_issues_list: { id: number; name: string; count: number }[]
  by_status: { key: string | null; label: string | null; count: number }[]
  by_customer: { id: number; name: string; count: number }[]
  growth: { month: string; count: number }[]
}

export function useSiteSummary(reloadKey: unknown) {
  const [data, setData] = React.useState<SiteSummary | null>(null)
  React.useEffect(() => {
    let alive = true
    api.get<SiteSummary>('/sites/summary/').then((r) => { if (alive) setData(r.data) }).catch(() => { if (alive) setData(null) })
    return () => { alive = false }
  }, [reloadKey])
  return data
}

