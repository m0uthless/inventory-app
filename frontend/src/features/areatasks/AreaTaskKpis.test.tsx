import { render, screen } from '@testing-library/react'
import { ThemeProvider } from '@mui/material/styles'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import AreaTaskKpis from './AreaTaskKpis'
import { resetPublicSettingsCache } from '../settings/publicSettings'
import { THEME_REGISTRY } from '../../theme/themeRegistry'

const theme = THEME_REGISTRY.default.build('light')
const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@shared/api/client', () => ({ api }))

beforeEach(() => { api.get.mockReset(); resetPublicSettingsCache() })

describe('AreaTaskKpis', () => {
  it('i completati recenti seguono i giorni delle Impostazioni', async () => {
    api.get.mockResolvedValue({ data: { area_tasks_hide_completed_days: 10 } })
    const s = { mine: 1, mine_in_progress: 0, mine_waiting: 0, unassigned: 2, done_recent: 4, converted_recent: 0, open: 3, da_fare: 1, in_corso: 1, in_attesa: 1, overdue: 0, due_today: 0, due_week: 0, created_week: 0, trend: [] } as never
    render(<ThemeProvider theme={theme}><AreaTaskKpis s={s} view="all" onView={vi.fn()} statusPick={[]} onStatusPick={vi.fn()} /></ThemeProvider>)
    expect(await screen.findByText(/completati negli ultimi 10 giorni/)).toBeInTheDocument()
  })
})
