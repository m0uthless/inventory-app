import { fireEvent, render, screen } from '@testing-library/react'
import { ThemeProvider } from '@mui/material/styles'
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { THEME_REGISTRY } from '../../theme/themeRegistry'
import { returnPathOf } from '../../auth/returnPath'
import { mobileRoutes } from './mobileRoutes'

const theme = THEME_REGISTRY.default.build('light')
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('@shared/api/client', () => ({ api }))

type AuthMock = { me: unknown; loading: boolean; hasPerm: (p: string) => boolean }
const auth = vi.hoisted(() => ({ value: {} as AuthMock }))
vi.mock('../../auth/AuthProvider', () => ({ useAuth: () => auth.value }))

// La firma vera è un canvas: qui un pulsante che «firma» subito.
vi.mock('../../features/maintenance/mobile/SignaturePad', () => ({
  default: ({ title, onConfirm }: { title: string; onConfirm: (s: string) => void }) => (
    <button type="button" onClick={() => onConfirm(`data:image/png;base64,${title.length}`)}>Firma qui: {title}</button>
  ),
}))

const ROW = {
  target: 'inventory', plan_id: 7, plan_title: 'Verifica semestrale', plan_alert_days_before: 15,
  inventory_id: 12, inventory_name: 'PACS-01', customer_id: 3, customer_code: 'C3', customer_name: 'AUSL Bologna',
  site_name: 'Maggiore', next_due_date: '2026-11-10', schedule_type: 'interval',
}
const TECHS = [{ id: 4, full_name: 'Luca Bianchi' }]
const KEY = 'archie.mreport.7.inventory.12'

const setAuth = (over: Partial<AuthMock> = {}) => {
  auth.value = {
    me: { id: 1, username: 'luca', is_superuser: false, disabled_modules: [] },
    loading: false,
    hasPerm: (p: string) => p === 'core.access_archie' || p === 'maintenance.add_maintenanceevent',
    ...over,
  }
}

function LoginProbe() {
  const loc = useLocation()
  return <div>Login, poi torna a {returnPathOf(loc.state)}</div>
}

const show = (url: string) => {
  const router = createMemoryRouter([{ path: '/login', element: <LoginProbe /> }, ...mobileRoutes], { initialEntries: [url] })
  render(<ThemeProvider theme={theme}><RouterProvider router={router} /></ThemeProvider>)
  return router
}

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))

async function toSummary(url = '/m/rapportino/7/inventory/12') {
  show(url)
  fireEvent.click(await screen.findByRole('button', { name: /Biotron S\.p\.A\./ }))
  await screen.findByRole('heading', { name: 'Intervento' })
  click('Avanti')
  fireEvent.change(screen.getByLabelText(/Lavoro eseguito/), { target: { value: 'Pulizia e verifica' } })
  click('Avanti')
  await screen.findByRole('heading', { name: 'Dove e quanto' })
  click('Avanti')
  await screen.findByRole('heading', { name: 'Riepilogo' })
}

async function signAll() {
  fireEvent.change(screen.getByLabelText(/Nome e cognome di chi firma/), { target: { value: 'Mario Rossi' } })
  click('Firma del tecnico')
  click(/Firma qui: Firma del tecnico/)
  click('Firma del cliente')
  click(/Firma qui: Firma del cliente/)
}

const expectUnsigned = () => {
  expect(screen.getByRole('button', { name: 'Firma del tecnico' })).toBeInTheDocument()
  expect(screen.queryByRole('img', { name: 'Firma del tecnico' })).toBeNull()
  expect(screen.queryByRole('img', { name: 'Firma del cliente' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Invia il rapportino' })).toBeDisabled()
}

describe('MaintenanceReportMobile', () => {
  beforeEach(() => {
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo // jsdom non lo implementa
    localStorage.clear()
    api.get.mockReset(); api.post.mockReset()
    api.get.mockImplementation((url: string, cfg?: { params?: { due?: string } }) =>
      Promise.resolve({ data: url === '/po-report-requests/mine/' ? [] : url === '/techs/' ? TECHS : cfg?.params?.due === 'next30' ? [] : [ROW] }))
    setAuth()
  })

  it('senza sessione porta al login e poi ritorna all\'URL completo', async () => {
    setAuth({ me: null })
    show('/m/rapportino/7/inventory/12?da=qr')
    expect(await screen.findByText('Login, poi torna a /m/rapportino/7/inventory/12?da=qr')).toBeInTheDocument()
  })

  it('senza il permesso di registrare rapportini non si entra', async () => {
    // Senza permessi di manutenzione la pagina chiede solo le richieste del PO: se non c'è accesso, 403.
    setAuth({ hasPerm: (p: string) => p === 'core.access_archie' })
    api.get.mockRejectedValue(new Error('404'))
    show('/m/rapportino')
    expect(await screen.findByText(/403/)).toBeInTheDocument()
    expect(api.get).not.toHaveBeenCalledWith('/maintenance-plans/todo/', expect.anything())
  })

  it('modulo Manutenzione spento: 404', async () => {
    setAuth({ me: { id: 1, is_superuser: false, disabled_modules: ['maintenance', 'purchase_orders'] } })
    show('/m/rapportino')
    expect(await screen.findByText('Questa pagina non esiste')).toBeInTheDocument()
  })

  it('dall\'elenco si sceglie la scadenza', async () => {
    show('/m/rapportino')
    fireEvent.click(await screen.findByRole('button', { name: /PACS-01/ }))
    expect(await screen.findByRole('heading', { name: 'Intestazione' })).toBeInTheDocument()
    expect(api.get).toHaveBeenCalledWith('/maintenance-plans/todo/', expect.objectContaining({ params: expect.objectContaining({ due: 'overdue', target: 'inventory' }) }))
  })

  it('da URL con la scadenza salta al passo 2', async () => {
    show('/m/rapportino/7/inventory/12')
    expect(await screen.findByRole('heading', { name: 'Intestazione' })).toBeInTheDocument()
    expect(screen.getByText(/PACS-01/)).toBeInTheDocument()
    expect(api.get).toHaveBeenCalledWith('/maintenance-plans/todo/', expect.objectContaining({ params: expect.objectContaining({ plan: '7', target: 'inventory' }) }))
  })

  it('KO senza lavoro eseguito blocca «Avanti»', async () => {
    show('/m/rapportino/7/inventory/12')
    fireEvent.click(await screen.findByRole('button', { name: /Biotron S\.p\.A\./ }))
    fireEvent.click(await screen.findByRole('radio', { name: /KO/ }))
    click('Avanti')
    await screen.findByRole('heading', { name: 'Lavoro' })
    click('Avanti')
    expect(screen.getByRole('heading', { name: 'Lavoro' })).toBeInTheDocument()
    expect(screen.getByText(/Per KO e parziale scrivi/)).toBeInTheDocument()
  })

  it('invio: errore di rete, «Riprova» con lo stesso client_uuid, poi bozza cancellata', async () => {
    api.post
      .mockRejectedValueOnce({ isAxiosError: true, message: 'Network Error' })
      .mockResolvedValueOnce({ status: 201, data: { id: 55, report: { company: 'biotron', company_label: 'Biotron S.p.A.', number: 31170 } } })
    await toSummary()
    expect(localStorage.getItem(KEY)).not.toBeNull()
    await signAll()
    click('Invia il rapportino')
    expect(await screen.findByRole('button', { name: 'Riprova' })).toBeInTheDocument()
    click('Riprova')
    expect(await screen.findByText('Rapportino n. 31170 salvato')).toBeInTheDocument()
    expect(api.post).toHaveBeenCalledTimes(2)
    const [url, first] = api.post.mock.calls[0]
    const second = api.post.mock.calls[1][1]
    expect(url).toBe('/maintenance-events/signed-report/')
    expect(second.client_uuid).toBe(first.client_uuid)
    expect(second.tech_signature).toBe(first.tech_signature)
    expect(first).toMatchObject({ plan: 7, inventory: 12, company: 'biotron', tech: 4, work_done: 'Pulizia e verifica', customer_signer_name: 'Mario Rossi' })
    expect(screen.getByRole('link', { name: 'Apri il PDF' })).toHaveAttribute('href', '/api/maintenance-events/55/pdf/')
    expect(localStorage.getItem(KEY)).toBeNull()
    expect(localStorage.getItem('archie.mreport.company')).toBe('biotron')
  })

  it('errori di validazione del server mostrati sul riepilogo', async () => {
    api.post.mockRejectedValueOnce({ isAxiosError: true, message: 'x', response: { status: 400, data: { place_other: ["Indica il luogo dell'intervento."] } } })
    await toSummary()
    await signAll()
    click('Invia il rapportino')
    expect(await screen.findByText(/Luogo: Indica il luogo dell'intervento\./)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Riepilogo' })).toBeInTheDocument()
    expect(localStorage.getItem(KEY)).not.toBeNull()
  })

  it('modificare i dati dopo le firme le annulla tutte e due', async () => {
    await toSummary()
    await signAll()
    expect(screen.getByRole('img', { name: 'Firma del cliente' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Invia il rapportino' })).toBeEnabled()
    click('Modifica: Lavoro')
    fireEvent.change(screen.getByLabelText(/Lavoro eseguito/), { target: { value: 'Altro testo' } })
    click('Avanti')
    await screen.findByRole('heading', { name: 'Dove e quanto' })
    click('Avanti')
    await screen.findByRole('heading', { name: 'Riepilogo' })
    expectUnsigned()
  })

  it('«Indietro» dal riepilogo annulla le firme', async () => {
    await toSummary()
    await signAll()
    click('Indietro')
    await screen.findByRole('heading', { name: 'Dove e quanto' })
    click('Avanti')
    await screen.findByRole('heading', { name: 'Riepilogo' })
    expectUnsigned()
  })

  it('cambiare il nome di chi firma annulla le firme', async () => {
    await toSummary()
    await signAll()
    fireEvent.change(screen.getByLabelText(/Nome e cognome di chi firma/), { target: { value: 'Maria Rossi' } })
    expectUnsigned()
  })

  it('una bozza completa ripresa (dopo un nuovo login) riparte dal riepilogo, da firmare', async () => {
    localStorage.setItem(KEY, JSON.stringify({
      client_uuid: '11111111-2222-4333-8444-555555555555', plan: 7, due_date: '2026-11-10', inventory: 12, device: null, performed_at: '2026-11-20',
      result: 'ok', tech: 4, company: 'biotron', intervention_type: 'contract', request_text: 'Manutenzione programmata — Verifica semestrale',
      request_date: '2026-11-10', work_done: 'Fatto', instruments: [], spare_parts: [], place: 'on_site', place_other: '',
      start_time: '', end_time: '', hours_text: '', km: null, customer_signer_name: 'Mario Rossi',
    }))
    show('/m/rapportino/7/inventory/12')
    expect(await screen.findByRole('heading', { name: 'Riepilogo' })).toBeInTheDocument()
    expectUnsigned()
  })

  it('una bozza di un\'altra scadenza si scarta: nuovo client_uuid e valori di partenza', async () => {
    const OLD = '11111111-2222-4333-8444-555555555555'
    localStorage.setItem(KEY, JSON.stringify({
      client_uuid: OLD, plan: 7, due_date: '2026-05-10', inventory: 12, device: null, performed_at: '2026-05-12',
      result: 'ok', tech: 4, company: 'biotron', intervention_type: 'contract', request_text: 'Vecchio',
      request_date: '2026-05-10', work_done: 'Vecchio lavoro', instruments: [], spare_parts: [], place: 'on_site', place_other: '',
      start_time: '', end_time: '', hours_text: '', km: null, customer_signer_name: 'Mario Rossi',
    }))
    show('/m/rapportino/7/inventory/12')
    expect(await screen.findByRole('heading', { name: 'Intestazione' })).toBeInTheDocument()
    const d = JSON.parse(localStorage.getItem(KEY) as string)
    expect(d.client_uuid).not.toBe(OLD)
    expect(d.due_date).toBe('2026-11-10')
    expect(d.work_done).toBe('')
  })

  it('risposta 200 (già salvato per questo client_uuid): lo dice e svuota la bozza', async () => {
    api.post.mockResolvedValueOnce({ status: 200, data: { id: 55, report: { company: 'biotron', company_label: 'Biotron S.p.A.', number: 31170 } } })
    await toSummary()
    await signAll()
    click('Invia il rapportino')
    expect(await screen.findByText('Questo rapportino era già stato salvato: n. 31170')).toBeInTheDocument()
    expect(screen.queryByText(/31170 salvato/)).toBeNull()
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('una bozza incompleta riparte dall\'intestazione', async () => {
    localStorage.setItem(KEY, JSON.stringify({ client_uuid: '11111111-2222-4333-8444-555555555555', company: 'biotron', work_done: '' }))
    show('/m/rapportino/7/inventory/12')
    expect(await screen.findByRole('heading', { name: 'Intestazione' })).toBeInTheDocument()
  })

  it('più sistemi dalla selezione: un rapportino, tutti nel riepilogo e nell\'invio', async () => {
    const ROW2 = { ...ROW, plan_id: 8, plan_title: 'Backup', inventory_id: 13, inventory_name: 'PACS-02' }
    api.get.mockImplementation((url: string) =>
      Promise.resolve({ data: url === '/techs/' ? TECHS : url === '/maintenance-plans/todo/' ? [ROW, ROW2] : [] }))
    api.post.mockResolvedValueOnce({ status: 201, data: { id: 56, report: { company: 'biotron', company_label: 'Biotron S.p.A.', number: 31171 } } })
    await toSummary('/m/rapportino/7/inventory/12?altri=8.i.13')
    expect(screen.getByText(/Cliente e apparecchi · 2/)).toBeInTheDocument()
    expect(screen.getByText(/PACS-02/)).toBeInTheDocument()
    await signAll()
    click('Invia il rapportino')
    expect(await screen.findByText('Rapportino n. 31171 salvato')).toBeInTheDocument()
    expect(api.post.mock.calls[0][1]).toMatchObject({ plan: 7, inventory: 12, targets: [{ plan: 8, inventory: 13 }] })
    expect(api.post.mock.calls[0][1].request_text).toContain('Verifica semestrale, Backup')
  })

  it('un sistema della selezione già registrato: non si compila', async () => {
    show('/m/rapportino/7/inventory/12?altri=8.i.99')
    expect(await screen.findByText(/non è più da registrare/)).toBeInTheDocument()
  })
})
