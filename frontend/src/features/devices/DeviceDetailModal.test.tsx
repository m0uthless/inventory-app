import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ThemeProvider } from '@mui/material/styles'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import DeviceDetailModal from './DeviceDetailModal'
import type { DeviceDetail } from './types'
import { THEME_REGISTRY } from '../../theme/themeRegistry'

const theme = THEME_REGISTRY.default.build('light')
const api = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn(), post: vi.fn(), delete: vi.fn() }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }))
vi.mock('@shared/api/client', () => ({ api }))
vi.mock('@shared/ui/toast', () => ({ useToast: () => toast }))

const detail: DeviceDetail = {
  id: 4, customer: 2, customer_name: 'AUSL Imola', site: 10, site_name: 'Ospedale', type: 1, type_name: 'CT', status: 2, status_name: 'Attivo',
  manufacturer: null, manufacturer_name: null, model: 'Revolution', serial_number: 'SN-77', inventario: 'INV-5', vendor: 'Philips',
  reparto: 'Radiologia', room: 'Sala 2', location: 'Piano terra', note: '', ip: '10.0.0.5', aetitle: 'CT_REV', vlan: true, wifi: false, rispacs: true, dose: false,
  rispacs_links: [{ id: 1, rispacs: 3, rispacs_name: 'PACS Vue' }],
}
const LISTS: Record<string, unknown> = {
  '/vendors/': ['Biotron', 'Philips'],
  '/sites/': [{ id: 10, name: 'Ospedale' }],
  '/device-types/': [{ id: 1, name: 'CT' }],
  '/device-statuses/': [{ id: 2, name: 'Attivo' }],
  '/device-manufacturers/': [],
  '/contracts/': [{ id: 8, code: 'CTR-2026-001', title: 'Assistenza CT' }],
}

const show = () => render(<ThemeProvider theme={theme}><MemoryRouter>
  <DeviceDetailModal detail={detail} canChange canDelete canViewContracts onClose={vi.fn()} onSaved={vi.fn()} onDelete={vi.fn()} onRestore={vi.fn()} />
</MemoryRouter></ThemeProvider>)

const openEdit = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Altre azioni' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Modifica' }))
}

describe('DeviceDetailModal', () => {
  beforeEach(() => {
    Object.values(api).forEach((f) => f.mockReset())
    api.get.mockImplementation((url: string) => Promise.resolve({ data: LISTS[url] ?? [] }))
    api.patch.mockResolvedValue({ data: {} })
  })

  it('mostra le sezioni e i dati del Portal in sola lettura', async () => {
    show()
    expect(await screen.findByText('Dal Portal')).toBeInTheDocument()
    for (const s of ['Dove si trova', 'Contratti', 'Attività recente']) expect(screen.getByText(s)).toBeInTheDocument()
    expect(screen.getByRole('listitem', { name: 'VLAN: sì' })).toBeInTheDocument()
    expect(screen.getByRole('listitem', { name: 'WiFi: no' })).toBeInTheDocument()
    expect(screen.getByLabelText("Copia l'IP")).toBeInTheDocument()
    expect(screen.getByText('Si modificano dal Portal.')).toBeInTheDocument()
    expect(screen.getByText('10.0.0.5')).toBeInTheDocument()
    expect(screen.getByText('INV-5')).toBeInTheDocument()
    expect(screen.getByText('PACS Vue')).toBeInTheDocument()
    expect(screen.getByText('Assistenza CT')).toBeInTheDocument()
  })

  it('in modifica i dati del Portal restano testo; si salvano solo i campi cambiati', async () => {
    show()
    await openEdit()
    expect(screen.queryByLabelText('Indirizzo IP')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Numero di inventario')).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Reparto'), { target: { value: 'Medicina nucleare' } })
    fireEvent.mouseDown(within(screen.getByTestId('rec-vendor')).getByRole('combobox'))
    fireEvent.click(screen.getByRole('option', { name: 'Biotron' }))
    fireEvent.click(screen.getByRole('button', { name: 'Salva le modifiche' }))
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1))
    const [url, body] = api.patch.mock.calls[0]
    expect(url).toBe('/devices/4/')
    expect(body).toEqual({ reparto: 'Medicina nucleare', vendor: 'Biotron' })
  })

  it('il logo del produttore compare in una card solo se esiste', async () => {
    const { unmount } = show()
    await screen.findByText('Dal Portal')
    expect(screen.queryByRole('img', { name: 'GE' })).not.toBeInTheDocument()
    unmount()
    render(<ThemeProvider theme={theme}><MemoryRouter>
      <DeviceDetailModal detail={{ ...detail, manufacturer: 3, manufacturer_name: 'GE', manufacturer_logo_url: '/media/ge.png' }} canChange canDelete canViewContracts onClose={vi.fn()} onSaved={vi.fn()} onDelete={vi.fn()} onRestore={vi.fn()} />
    </MemoryRouter></ThemeProvider>)
    expect(await screen.findByRole('img', { name: 'GE' })).toHaveAttribute('src', '/media/ge.png')
  })

  it('i contratti si leggono filtrati per device', async () => {
    show()
    await screen.findByText('Assistenza CT')
    expect(api.get).toHaveBeenCalledWith('/contracts/', expect.objectContaining({ params: expect.objectContaining({ device: 4 }) }))
  })

  it('card Manutenzione: piani del device con la prossima scadenza', async () => {
    const MT: Record<string, unknown> = {
      '/maintenance-plan-devices/': [{ id: 9, plan: 77, device: 4, plan_title: 'Preventiva TC', schedule_type: 'interval', interval_value: 6, interval_unit: 'months', effective_due_date: '2027-01-10' }],
      '/maintenance-plans/todo/': [{ target: 'device', plan_id: 77, device_id: 4, next_due_date: '2027-01-10' }],
      '/maintenance-events/': [{ id: 3, plan: 77, device: 4, performed_at: '2026-07-02', result: 'ok' }],
    }
    api.get.mockImplementation((url: string) => Promise.resolve({ data: MT[url] ?? LISTS[url] ?? [] }))
    render(<ThemeProvider theme={theme}><MemoryRouter>
      <DeviceDetailModal detail={detail} canChange canDelete canViewContracts canViewMaintenance onClose={vi.fn()} onSaved={vi.fn()} onDelete={vi.fn()} onRestore={vi.fn()} />
    </MemoryRouter></ThemeProvider>)
    expect(await screen.findByText('Preventiva TC')).toBeInTheDocument()
    expect(screen.getByText('Manutenzione')).toBeInTheDocument()
    expect(screen.getByText(/Ogni 6 mesi/)).toBeInTheDocument()
    expect(screen.getByText(/entro il/)).toBeInTheDocument()
    expect(api.get).toHaveBeenCalledWith('/maintenance-plan-devices/', expect.objectContaining({ params: expect.objectContaining({ device: 4 }) }))
  })

  it('card Manutenzione vuota', async () => {
    render(<ThemeProvider theme={theme}><MemoryRouter>
      <DeviceDetailModal detail={detail} canChange canDelete canViewContracts canViewMaintenance onClose={vi.fn()} onSaved={vi.fn()} onDelete={vi.fn()} onRestore={vi.fn()} />
    </MemoryRouter></ThemeProvider>)
    expect(await screen.findByText('Nessun piano di manutenzione.')).toBeInTheDocument()
  })

  it('card Manutenzione: piano non attivo non risulta «fatta»', async () => {
    const MT: Record<string, unknown> = {
      '/maintenance-plan-devices/': [{ id: 9, plan: 78, device: 4, plan_title: 'Vecchio piano', plan_is_active: false, schedule_type: 'interval', interval_value: 1, interval_unit: 'years' }],
    }
    api.get.mockImplementation((url: string) => Promise.resolve({ data: MT[url] ?? LISTS[url] ?? [] }))
    render(<ThemeProvider theme={theme}><MemoryRouter>
      <DeviceDetailModal detail={detail} canChange canDelete canViewContracts canViewMaintenance onClose={vi.fn()} onSaved={vi.fn()} onDelete={vi.fn()} onRestore={vi.fn()} />
    </MemoryRouter></ThemeProvider>)
    expect(await screen.findByText('Vecchio piano')).toBeInTheDocument()
    expect(screen.getByText(/piano non attivo/)).toBeInTheDocument()
    expect(screen.queryByText(/fatta in questo ciclo/)).toBeNull()
  })
})
