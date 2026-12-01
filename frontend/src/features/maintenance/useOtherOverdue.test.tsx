import { renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useOtherOverdue } from './mtTarget'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@shared/api/client', () => ({ api }))
vi.mock('../../auth/AuthProvider', () => ({ useAuth: () => ({ hasPerm: () => true, me: {} }) }))

describe('useOtherOverdue', () => {
  it('chiede solo il numero delle scadute dell\'altro lato', async () => {
    api.get.mockResolvedValue({ data: { other_overdue: 4 } })
    const { result } = renderHook(() => useOtherOverdue('inventory', { area: 'none' }, 0))
    await waitFor(() => expect(result.current).toBe(4))
    expect(api.get).toHaveBeenCalledWith('/maintenance-plans/todo-stats/', { params: { target: 'inventory', area: 'none', only: 'other_overdue' } })
  })
})
