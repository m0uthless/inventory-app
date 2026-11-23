import { renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { resetPublicSettingsCache, usePublicSettings, useWaitingReasonMeta } from './publicSettings'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@shared/api/client', () => ({ api }))

beforeEach(() => { api.get.mockReset(); resetPublicSettingsCache() })

describe('impostazioni pubbliche', () => {
  it('motivi dell\'attesa dal server', async () => {
    api.get.mockResolvedValue({ data: { waiting_reasons: [{ key: 'siemens', label: 'Siemens' }], maintenance_default_alert_days: 21, upload_max_mb: { issue: 5 } } })
    const { result } = renderHook(() => useWaitingReasonMeta())
    await waitFor(() => expect(result.current).toEqual({ siemens: { label: 'Siemens' } }))
    const s = renderHook(() => usePublicSettings()).result
    expect(s.current.maintenance_default_alert_days).toBe(21)
    expect(s.current.upload_max_mb.issue).toBe(5)
    expect(api.get).toHaveBeenCalledTimes(1)
  })

  it('senza risposta valgono i valori di oggi', async () => {
    api.get.mockRejectedValue(new Error('x'))
    const { result } = renderHook(() => usePublicSettings())
    expect(result.current.waiting_reasons.map((r) => r.key)).toEqual(['philips', 'elco', 'cliente', 'exprivia', 'altro'])
    expect(result.current.maintenance_default_alert_days).toBe(14)
    expect(result.current.upload_max_mb.issue).toBe(25)
  })
})
