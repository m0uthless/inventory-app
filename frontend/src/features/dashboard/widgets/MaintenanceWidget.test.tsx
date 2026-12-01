import { render, waitFor } from '@testing-library/react'
import { ThemeProvider } from '@mui/material/styles'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@shared/api/client', () => ({ api }))

import MaintenanceWidget from './MaintenanceWidget'
import { THEME_REGISTRY } from '../../../theme/themeRegistry'

const theme = THEME_REGISTRY.default.build('light')

describe('MaintenanceWidget', () => {
  beforeEach(() => { api.get.mockReset(); api.get.mockResolvedValue({ data: { results: [], next: null, overdue: 0, overdue_by_customer: [] } }) })

  it('conta inventari e device insieme', async () => {
    render(<ThemeProvider theme={theme}><MemoryRouter><MaintenanceWidget /></MemoryRouter></ThemeProvider>)
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/maintenance-plans/todo-stats/', { params: { target: 'all' } }))
    expect(api.get).toHaveBeenCalledWith('/maintenance-plans/todo/', expect.objectContaining({ params: expect.objectContaining({ target: 'all' }) }))
  })
})
