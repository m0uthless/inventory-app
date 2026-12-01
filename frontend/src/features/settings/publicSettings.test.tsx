import { renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reasonOptions, resetPublicSettingsCache, usePublicSettings, useWaitingReasonMeta, waitingReasonLabel } from './publicSettings'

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

  it('scelte del motivo: il motivo già salvato resta anche se tolto dall\'elenco', () => {
    const meta = { philips: { label: 'Philips' } }
    expect(reasonOptions(meta, 'elco', 'Elco')).toEqual([{ value: 'philips', label: 'Philips' }, { value: 'elco', label: 'Elco' }])
    expect(reasonOptions(meta, 'philips')).toEqual([{ value: 'philips', label: 'Philips' }])
    expect(reasonOptions(meta, '')).toEqual([{ value: 'philips', label: 'Philips' }])
  })

  it('valori per i testi: predefiniti di oggi', () => {
    api.get.mockRejectedValue(new Error('x'))
    const s = renderHook(() => usePublicSettings()).result.current
    expect([s.issues_autoclose_days, s.area_tasks_hide_completed_days, s.maintenance_notify_window_days, s.notifications_digest_hour]).toEqual([2, 3, 30, 8])
  })

  it('etichetta di un motivo fuori dai componenti (cronologia della issue)', async () => {
    api.get.mockResolvedValue({ data: { waiting_reasons: [{ key: 'siemens healthineers', label: 'Siemens Healthineers' }] } })
    expect(waitingReasonLabel('philips')).toBe('Philips')
    const { result } = renderHook(() => useWaitingReasonMeta())
    await waitFor(() => expect(result.current['siemens healthineers']).toBeTruthy())
    expect(waitingReasonLabel('siemens healthineers')).toBe('Siemens Healthineers')
    expect(waitingReasonLabel('elco')).toBe('Elco')
  })
})
