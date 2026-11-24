import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ThemeProvider } from '@mui/material/styles'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import PlanDialog from './PlanDialog'
import { resetPublicSettingsCache } from '../settings/publicSettings'
import { THEME_REGISTRY } from '../../theme/themeRegistry'
import type { PlanRow } from '../../pages/maintenanceTypes'
import { TARGET_LABEL } from '../assets/groupLabels'

const theme = THEME_REGISTRY.default.build('light')
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }))
vi.mock('@shared/api/client', () => ({ api }))
vi.mock('@shared/ui/toast', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }) }))
vi.mock('../../ui/CustomFieldsEditor', () => ({ default: () => null }))

const customers = [{ id: 5, name: 'AUSL Bologna' }]
const devices = [
  { id: 41, site: 1, site_name: 'Ospedale Maggiore', type_name: 'TC', manufacturer_name: 'Siemens', model: 'SOMATOM', serial_number: '108341', reparto: 'Radiologia', room: 'Sala TC 1' },
  { id: 42, site: 2, site_name: 'Bellaria', type_name: 'RM', manufacturer_name: 'Philips', model: 'Ingenia', serial_number: '45117', reparto: 'Radiologia', room: 'Sala RM' },
]
const members = [{ id: 9, plan: 77, device: 42 }]

const show = (plan: PlanRow | null = null, defaultTarget: 'inventory' | 'device' = 'inventory') =>
  render(<ThemeProvider theme={theme}><PlanDialog open plan={plan} customers={customers} defaultTarget={defaultTarget} onClose={vi.fn()} onSaved={vi.fn()} /></ThemeProvider>)

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset()); resetPublicSettingsCache()
  api.get.mockImplementation((u: string) => {
    if (u === '/devices/') return Promise.resolve({ data: { results: devices, next: null } })
    if (u === '/maintenance-plan-devices/') return Promise.resolve({ data: { results: members, next: null } })
    if (u === '/app-settings/public/') return Promise.resolve({ data: { maintenance_default_alert_days: 21 } })
    if (u === '/maintenance-plans/compute-due-date/') return Promise.resolve({ data: { next_due_date: '2027-05-01' } })
    return Promise.resolve({ data: { results: [], next: null } })
  })
  api.post.mockImplementation((u: string) => Promise.resolve({ data: u === '/maintenance-plans/' ? { id: 77 } : { id: 1 } }))
})

describe('PlanDialog · cosa copre', () => {
  it('in creazione chiede cosa copre il piano', () => {
    show()
    const g = screen.getByRole('radiogroup', { name: 'Cosa copre' })
    expect(within(g).getByRole('radio', { name: new RegExp(TARGET_LABEL.inventory) })).toBeTruthy()
    expect(within(g).getByRole('radio', { name: new RegExp(TARGET_LABEL.device) })).toBeTruthy()
    expect(screen.getByText('Inventari per tipo')).toBeTruthy()
    expect(screen.getByText('Scelti uno per uno')).toBeTruthy()
  })

  it('con Device non ci sono i tipi e serve almeno un device', async () => {
    show(null, 'device')
    expect(screen.queryByText('Tipi di inventario coperti')).toBeNull()
    expect(screen.getByText(/Scegli prima il cliente/)).toBeTruthy()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Crea piano' })).not.toBeDisabled())
    fireEvent.click(screen.getByRole('button', { name: 'Crea piano' }))
    expect(api.post).not.toHaveBeenCalled()
    expect(await screen.findByText('Scegli almeno un device.')).toBeTruthy()
  })

  it('crea il piano Device e poi aggiunge i device scelti', async () => {
    show(null, 'device')
    fireEvent.mouseDown(screen.getByRole('combobox', { name: /Cliente/ }))
    fireEvent.click(await screen.findByRole('option', { name: 'AUSL Bologna' }))
    fireEvent.change(screen.getByLabelText(/Titolo/), { target: { value: 'Preventiva TC' } })
    const tc = await screen.findByRole('checkbox', { name: /TC Siemens SOMATOM/ })
    expect(screen.getByText('senza piano')).toBeTruthy()
    expect(screen.getByText('già in 1 piano')).toBeTruthy()
    fireEvent.click(tc)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Crea piano' })).not.toBeDisabled())
    fireEvent.click(screen.getByRole('button', { name: 'Crea piano' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/maintenance-plan-devices/', { plan: 77, device: 41 }))
    const planPayload = api.post.mock.calls.find((c) => c[0] === '/maintenance-plans/')?.[1]
    expect(planPayload).toMatchObject({ target: 'device', customer: 5, title: 'Preventiva TC' })
    expect(planPayload).not.toHaveProperty('inventory_types')
  })

  it('mostra gli interventi l\'anno per ogni device', () => {
    show(null, 'device')
    fireEvent.change(screen.getByLabelText(/^Ogni/), { target: { value: '6' } })
    fireEvent.mouseDown(screen.getByRole('combobox', { name: /Unità/ }))
    fireEvent.click(screen.getByRole('option', { name: 'mesi' }))
    expect(screen.getByText(/2 interventi l'anno/)).toBeTruthy()
    expect(screen.getByText(/per ogni device/)).toBeTruthy()
  })

  it('in modifica la scelta non c\'è', () => {
    show({ id: 3, customer: 5, title: 'X', target: 'device', schedule_type: 'interval', next_due_date: '2027-01-01' } as PlanRow)
    expect(screen.queryByRole('radiogroup', { name: 'Cosa copre' })).toBeNull()
  })

  it('un piano nuovo propone l\'avviso delle Impostazioni', async () => {
    show()
    await waitFor(() => expect(screen.getByLabelText(/Avviso/)).toHaveValue(21))
  })
})
