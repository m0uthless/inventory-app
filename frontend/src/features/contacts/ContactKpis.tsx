import * as React from 'react'
import { api } from '@shared/api/client'

export type ContactSummary = {
  total: number
  customers: number
  primaries: number
  with_site: number
  without_site: number
  unreachable: number
  missing_phone: number
  missing_email: number
  customers_total: number
  customers_without_primary: number
  by_customer: { id: number; name: string; count: number }[]
  growth: { month: string; count: number }[]
}

export function useContactSummary(reloadKey: unknown) {
  const [data, setData] = React.useState<ContactSummary | null>(null)
  React.useEffect(() => {
    let alive = true
    api.get<ContactSummary>('/contacts/summary/').then((r) => { if (alive) setData(r.data) }).catch(() => { if (alive) setData(null) })
    return () => { alive = false }
  }, [reloadKey])
  return data
}

