import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ThemeProvider } from '@mui/material/styles'
import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@shared/api/client'
import { AuthProvider } from '../../auth/AuthProvider'
import { loginNavigation } from '../../auth/returnPath'
import { THEME_REGISTRY } from '../../theme/themeRegistry'
import { mobileRoutes } from './mobileRoutes'

// Client axios, interceptor del 401 e AuthProvider veri: solo la rete (adapter) è finta.
vi.mock('../../features/maintenance/mobile/SignaturePad', () => ({
  default: ({ title, onConfirm }: { title: string; onConfirm: (s: string) => void }) => (
    <button type="button" onClick={() => onConfirm('data:image/png;base64,AA')}>Firma qui: {title}</button>
  ),
}))

const theme = THEME_REGISTRY.default.build('light')
const PATH = '/m/rapportino/7/inventory/12?da=qr'
const KEY = 'archie.mreport.7.inventory.12'
const ME = {
  id: 1, username: 'luca', email: '', first_name: 'Luca', last_name: 'Bianchi', is_staff: true, is_superuser: false,
  groups: [], permissions: ['core.access_archie', 'maintenance.add_maintenanceevent'], disabled_modules: [],
}
const ROW = {
  target: 'inventory', plan_id: 7, plan_title: 'Verifica semestrale', plan_alert_days_before: 15, inventory_id: 12,
  inventory_name: 'PACS-01', customer_id: 3, customer_code: 'C3', customer_name: 'AUSL', next_due_date: '2026-11-10', schedule_type: 'interval',
}
const DRAFT = {
  client_uuid: '11111111-2222-4333-8444-555555555555', plan: 7, due_date: '2026-11-10', inventory: 12, device: null, performed_at: '2026-11-20',
  result: 'ok', tech: 4, company: 'biotron', intervention_type: 'contract', request_text: 'Manutenzione programmata — Verifica semestrale',
  request_date: '2026-11-10', work_done: 'Fatto', instruments: [], spare_parts: [], place: 'on_site', place_other: '',
  start_time: '', end_time: '', hours_text: '', km: null, customer_signer_name: 'Mario Rossi',
}

const reply = (config: InternalAxiosRequestConfig, status: number, data: unknown) => {
  const res = { data, status, statusText: String(status), headers: {}, config }
  return status < 400 ? Promise.resolve(res) : Promise.reject(Object.assign(new Error(`HTTP ${status}`), { isAxiosError: true, config, response: res }))
}

describe('rapportino dal telefono · sessione scaduta all\'invio', () => {
  const original = api.defaults.adapter
  beforeEach(() => {
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
    localStorage.clear()
    localStorage.setItem(KEY, JSON.stringify(DRAFT))
    window.history.pushState({}, '', PATH)
    const adapter: AxiosAdapter = (config) => {
      const url = config.url ?? ''
      if (url === '/auth/csrf/') return reply(config, 200, {})
      if (url === '/me/') return reply(config, 200, ME)
      if (url === '/techs/') return reply(config, 200, [{ id: 4, full_name: 'Luca Bianchi' }])
      if (url === '/maintenance-plans/todo/') return reply(config, 200, [ROW])
      if (url === '/maintenance-events/signed-report/') return reply(config, 401, { detail: 'Credenziali di autenticazione non fornite.' })
      return reply(config, 404, {})
    }
    api.defaults.adapter = adapter
  })
  afterEach(() => {
    api.defaults.adapter = original
    window.history.pushState({}, '', '/')
    vi.restoreAllMocks()
  })

  it('un 401 porta al login con next = la scadenza; la bozza resta', async () => {
    const assign = vi.spyOn(loginNavigation, 'assign').mockImplementation(() => {})
    const router = createMemoryRouter([{ path: '/login', element: <div>login</div> }, ...mobileRoutes], { initialEntries: [PATH] })
    render(<ThemeProvider theme={theme}><AuthProvider><RouterProvider router={router} /></AuthProvider></ThemeProvider>)

    // Bozza completa: si riparte dal riepilogo.
    expect(await screen.findByRole('heading', { name: 'Riepilogo' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Firma del tecnico' }))
    fireEvent.click(screen.getByRole('button', { name: /Firma qui: Firma del tecnico/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Firma del cliente' }))
    fireEvent.click(screen.getByRole('button', { name: /Firma qui: Firma del cliente/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Invia il rapportino' }))

    await waitFor(() => expect(assign).toHaveBeenCalledWith(`/login?next=${encodeURIComponent(PATH)}`))
    expect(localStorage.getItem(KEY)).not.toBeNull()
  })
})
