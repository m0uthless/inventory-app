import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ThemeProvider } from '@mui/material/styles'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import TodoDetailCard from './TodoDetailCard'
import { DueDateOverrideDialog } from './MaintenanceLegacy'
import { THEME_REGISTRY } from '../../theme/themeRegistry'
import type { TodoRow } from '../../pages/maintenanceTypes'

const theme = THEME_REGISTRY.default.build('light')
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }))
vi.mock('@shared/api/client', () => ({ api }))
vi.mock('@shared/ui/toast', () => ({ useToast: () => toast }))

const row = {
  target: 'device', plan_id: 7, plan_title: 'Preventiva TC', plan_alert_days_before: 14, device_id: 41, device_label: 'TC Siemens SOMATOM',
  serial_number: '108341', reparto: 'Radiologia', room: 'Sala TC 1', customer_id: 5, customer_code: 'C', customer_name: 'AUSL Bologna',
  site_id: 1, site_name: 'Ospedale Maggiore', type_label: 'TC', next_due_date: '2027-01-10', plan_next_due_date: '2027-01-10', plan_device_id: 9,
  schedule_type: 'interval', interval_value: 6, interval_unit: 'months',
} as TodoRow
const inDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }
const wrap = (ui: React.ReactElement) => render(<ThemeProvider theme={theme}><MemoryRouter>{ui}</MemoryRouter></ThemeProvider>)

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset())
  api.get.mockResolvedValue({ data: { results: [], next: null } })
  api.patch.mockResolvedValue({ data: {} })
})

describe('Scadenza di un device', () => {
  it('mostra il device e legge lo storico del device', async () => {
    wrap(<TodoDetailCard row={row} onClose={vi.fn()} canRegister canEditDue onRegister={vi.fn()} onNotPlanned={vi.fn()} onEditDue={vi.fn()} onOpenPlan={vi.fn()} />)
    expect(screen.getAllByText('TC Siemens SOMATOM').length).toBeGreaterThan(0)
    expect(screen.getByText('108341')).toBeTruthy()
    expect(screen.getByText(/Radiologia › Sala TC 1/)).toBeTruthy()
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/maintenance-events/', expect.objectContaining({ params: expect.objectContaining({ device: 41 }) })))
  })

  it('la nuova data va sul device del piano', async () => {
    wrap(<DueDateOverrideDialog open row={row} onClose={vi.fn()} onSaved={vi.fn()} />)
    fireEvent.change(screen.getByLabelText(/Nuova scadenza/), { target: { value: '2027-02-20' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salva' }))
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/maintenance-plan-devices/9/', { due_date_override: '2027-02-20' }))
  })

  it('«Compila e firma» è in vista e sul PC mostra il link assoluto della pagina del rapportino', async () => {
    const inv = { ...row, target: 'inventory', plan_id: 5, inventory_id: 12, inventory_name: 'PACS', next_due_date: inDays(10) } as unknown as TodoRow
    wrap(<TodoDetailCard row={inv} onClose={vi.fn()} canRegister canEditDue onRegister={vi.fn()} onNotPlanned={vi.fn()} onEditDue={vi.fn()} onOpenPlan={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Compila e firma' }))
    const link = await screen.findByLabelText('Link')
    expect((link as HTMLInputElement).value).toBe(`${window.location.origin}/m/rapportino/5/inventory/12`)
    await waitFor(() => expect(screen.getByAltText('Codice QR del link')).toBeTruthy())
  })

  it('senza il permesso di registrare non c\'è «Compila e firma»', async () => {
    wrap(<TodoDetailCard row={row} onClose={vi.fn()} canRegister={false} canEditDue onRegister={vi.fn()} onNotPlanned={vi.fn()} onEditDue={vi.fn()} onOpenPlan={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Compila e firma' })).toBeNull()
    await screen.findByText('Nessun rapportino per questo device.')
  })

  it('«Compila e firma» c\'è per ogni scadenza da registrare, anche lontana', () => {
    wrap(<TodoDetailCard row={{ ...row, next_due_date: inDays(90), last_result: 'partial' }} onClose={vi.fn()} canRegister canEditDue onRegister={vi.fn()} onNotPlanned={vi.fn()} onEditDue={vi.fn()} onOpenPlan={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Compila e firma' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Registra rapportino' })).toBeTruthy()
  })

  it('scaduta e senza rapportino: «Compila e firma» c\'è', () => {
    wrap(<TodoDetailCard row={{ ...row, next_due_date: inDays(-3) }} onClose={vi.fn()} canRegister canEditDue onRegister={vi.fn()} onNotPlanned={vi.fn()} onEditDue={vi.fn()} onOpenPlan={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Compila e firma' })).toBeTruthy()
  })
})
