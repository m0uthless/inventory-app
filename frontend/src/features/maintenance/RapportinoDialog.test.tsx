import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ThemeProvider } from '@mui/material/styles'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import RapportinoDialog from './RapportinoDialog'
import { THEME_REGISTRY } from '../../theme/themeRegistry'
import type { TodoRow } from '../../pages/maintenanceTypes'

const theme = THEME_REGISTRY.default.build('light')
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }))
vi.mock('@shared/api/client', () => ({ api }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }))
vi.mock('@shared/ui/toast', () => ({ useToast: () => toast }))

const base = { plan_id: 7, plan_title: 'Preventiva', plan_alert_days_before: 14, customer_id: 5, customer_code: 'C', customer_name: 'AUSL Bologna', site_id: 1, site_name: 'HQ', next_due_date: '2027-01-10', schedule_type: 'interval', interval_value: 6, interval_unit: 'months' }
const devRow = { ...base, target: 'device', device_id: 41, device_label: 'TC Siemens SOMATOM', serial_number: '108341' } as TodoRow
const invRow = { ...base, target: 'inventory', inventory_id: 12, inventory_name: 'SRV-1' } as TodoRow
const techs = [{ id: 3, full_name: 'Luca Romano' }]

const show = (rows: TodoRow[]) => render(<ThemeProvider theme={theme}>
  <RapportinoDialog open rows={rows} techs={techs} customers={[]} canAddIssue onClose={vi.fn()} onSaved={vi.fn()} />
</ThemeProvider>)

const saveKo = async () => {
  fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Esito' })).getByRole('radio', { name: /KO/ }))
  fireEvent.change(screen.getByLabelText(/Note/), { target: { value: 'Alimentatore guasto' } })
  fireEvent.click(screen.getByRole('button', { name: /^Registra/ }))
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/maintenance-events/', expect.any(FormData)))
}

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset())
  api.post.mockResolvedValue({ data: { id: 1 } })
  api.get.mockResolvedValue({ data: { results: [], next: null } })
})

describe('RapportinoDialog · device', () => {
  it('invia il device e non propone issue per i KO', async () => {
    show([devRow])
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Esito' })).getByRole('radio', { name: /KO/ }))
    expect(screen.queryByText('Apri una issue per il problema')).toBeNull()
    await saveKo()
    const fd = api.post.mock.calls.find((c) => c[0] === '/maintenance-events/')![1] as FormData
    expect(fd.get('device')).toBe('41')
    expect(fd.get('inventory')).toBeNull()
    await new Promise((r) => setTimeout(r, 0))
    expect(api.post.mock.calls.some((c) => c[0] === '/issues/')).toBe(false)
  })

  it('con un inventario resta tutto com\'era (issue sul KO)', async () => {
    show([invRow])
    await saveKo()
    const fd = api.post.mock.calls.find((c) => c[0] === '/maintenance-events/')![1] as FormData
    expect(fd.get('inventory')).toBe('12')
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/issues/', expect.objectContaining({ inventory: 12 })))
  })
})
