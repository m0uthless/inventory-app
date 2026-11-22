import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ThemeProvider } from '@mui/material/styles'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import PlanDetailCard from './PlanDetailCard'
import { THEME_REGISTRY } from '../../theme/themeRegistry'
import type { PlanRow } from '../../pages/maintenanceTypes'

const theme = THEME_REGISTRY.default.build('light')
const api = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn(), post: vi.fn(), delete: vi.fn() }))
vi.mock('@shared/api/client', () => ({ api }))
vi.mock('@shared/ui/toast', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }) }))
vi.mock('../customers/CustomerTabs', () => ({ AuditFeedPanel: () => null }))

const plan = {
  id: 77, customer: 5, customer_name: 'AUSL Bologna', title: 'Preventiva TC', target: 'device', schedule_type: 'interval', interval_value: 6, interval_unit: 'months',
  next_due_date: '2027-05-01', alert_days_before: 14, is_active: true, covered_count: 1, todo_count: 1, overdue_count: 0, inventory_types: [], inventory_type_labels: [], can_edit: true,
} as unknown as PlanRow
const member = { id: 9, plan: 77, device: 41, device_label: 'TC Siemens SOMATOM', device_serial: '108341', site_name: 'Ospedale Maggiore', reparto: 'Radiologia', room: 'Sala TC 1', effective_due_date: '2027-05-01' }

const show = (onChanged = vi.fn()) => render(<ThemeProvider theme={theme}><MemoryRouter>
  <PlanDetailCard plan={plan} onClose={vi.fn()} canChange canDelete onEdit={vi.fn()} onDelete={vi.fn()} onRestore={vi.fn()} onPdf={vi.fn()} onTodo={vi.fn()} onChanged={onChanged} />
</MemoryRouter></ThemeProvider>)

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset())
  api.get.mockImplementation((u: string, cfg?: { params?: Record<string, unknown> }) => {
    if (u === '/maintenance-plan-devices/') return Promise.resolve({ data: { results: [member], next: null } })
    if (u === '/maintenance-plans/todo/') return Promise.resolve({ data: { results: cfg?.params?.target === 'device' ? [{ target: 'device', plan_id: 77, device_id: 41, next_due_date: '2027-05-01' }] : [], next: null } })
    return Promise.resolve({ data: { results: [], next: null } })
  })
  api.delete.mockResolvedValue({ data: {} })
})

describe('PlanDetailCard · piano Device', () => {
  it('mostra i device del piano, con il seriale e la scadenza', async () => {
    show()
    expect(await screen.findByText('TC Siemens SOMATOM')).toBeTruthy()
    expect(screen.getByText(/SN 108341/)).toBeTruthy()
    expect(screen.getByText(/Device coperti/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Aggiungi device' })).toBeTruthy()
    expect(screen.getByText('1 device scelti uno per uno')).toBeTruthy()
    await waitFor(() => expect(screen.getByText(/entro/)).toBeTruthy())
  })

  it('toglie un device dal piano dopo la conferma', async () => {
    const onChanged = vi.fn()
    show(onChanged)
    fireEvent.click(await screen.findByRole('button', { name: 'Togli TC Siemens SOMATOM dal piano' }))
    const dlg = await screen.findByRole('dialog', { name: /Togliere il device/ })
    fireEvent.click(within(dlg).getByRole('button', { name: 'Togli dal piano' }))
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/maintenance-plan-devices/9/'))
    expect(onChanged).toHaveBeenCalled()
  })
})
