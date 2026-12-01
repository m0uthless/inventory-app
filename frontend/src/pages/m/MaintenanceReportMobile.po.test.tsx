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

vi.mock('../../features/maintenance/mobile/SignaturePad', () => ({
  default: ({ title, onConfirm }: { title: string; onConfirm: (s: string) => void }) => (
    <button type="button" onClick={() => onConfirm(`data:image/png;base64,${title.length}`)}>Firma qui: {title}</button>
  ),
}))

const REQ = {
  id: 5, po_number: 'PO-2026-17', customer_name: 'AUSL Bologna', customer_address: 'Via Roma 1', description: 'Monitor guasto',
  requested_at: '2026-11-22T09:30:00+01:00', requested_by_name: 'Anna Verdi', kind: 'extra', assets: [{ label: 'PACS-01 · pacs01' }, { label: 'CT Philips' }],
}
const KEY = 'archie.mreport.po.5'
const MAINT_KEY = 'archie.mreport.7.inventory.12'

// Un tecnico senza alcun permesso di manutenzione: solo l'accesso ad Archie.
const setAuth = (over: Partial<AuthMock> = {}) => {
  auth.value = {
    me: { id: 1, username: 'luca', first_name: 'Luca', last_name: 'Bianchi', is_superuser: false, disabled_modules: [] },
    loading: false,
    hasPerm: (p: string) => p === 'core.access_archie',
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

async function toSummary() {
  show('/m/rapportino/po/5')
  fireEvent.click(await screen.findByRole('button', { name: /Biotron S\.p\.A\./ }))
  await screen.findByRole('heading', { name: 'Intervento' })
  fireEvent.change(screen.getByLabelText(/Apparecchio/), { target: { value: 'Monitor 24"' } })
  click('Avanti')
  fireEvent.change(screen.getByLabelText(/Lavoro eseguito/), { target: { value: 'Sostituito il cavo' } })
  click('Avanti')
  await screen.findByRole('heading', { name: 'Dove e quanto' })
  click('Avanti')
  await screen.findByRole('heading', { name: 'Riepilogo' })
}

describe('rapportino del PO dal telefono', () => {
  beforeEach(() => {
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
    localStorage.clear()
    api.get.mockReset(); api.post.mockReset()
    api.get.mockImplementation((url: string) => {
      if (url === '/po-report-requests/mine/') return Promise.resolve({ data: [REQ] })
      if (url === '/po-report-requests/5/') return Promise.resolve({ data: REQ })
      return Promise.resolve({ data: [] })
    })
    setAuth()
  })

  it('senza permessi di manutenzione /m/rapportino mostra solo «Richieste per te»', async () => {
    show('/m/rapportino')
    expect(await screen.findByRole('heading', { name: /Richieste per te/ })).toBeInTheDocument()
    expect(screen.getByText(/PO-2026-17/)).toBeInTheDocument()
    expect(screen.queryByText('Quale scadenza')).toBeNull()
    expect(api.get).not.toHaveBeenCalledWith('/maintenance-plans/todo/', expect.anything())
  })

  it('chi ha anche la manutenzione vede le due cose', async () => {
    setAuth({ hasPerm: (p: string) => p === 'core.access_archie' || p === 'maintenance.add_maintenanceevent' })
    show('/m/rapportino')
    expect(await screen.findByRole('heading', { name: /Richieste per te/ })).toBeInTheDocument()
    expect(await screen.findByText('Quale scadenza')).toBeInTheDocument()
  })

  it('se «mine» fallisce la sezione sparisce e chi ha la manutenzione vede solo l\'elenco', async () => {
    setAuth({ hasPerm: (p: string) => p === 'core.access_archie' || p === 'maintenance.add_maintenanceevent' })
    api.get.mockImplementation((url: string) => (url === '/po-report-requests/mine/' ? Promise.reject(new Error('404')) : Promise.resolve({ data: [] })))
    show('/m/rapportino')
    expect(await screen.findByText('Quale scadenza')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /Richieste per te/ })).toBeNull()
  })

  it('senza manutenzione e con «mine» che fallisce: non si entra', async () => {
    api.get.mockImplementation(() => Promise.reject(new Error('404')))
    show('/m/rapportino')
    expect(await screen.findByText(/403/)).toBeInTheDocument()
  })

  it('senza sessione: login e poi ritorno alla richiesta', async () => {
    setAuth({ me: null })
    show('/m/rapportino/po/5')
    expect(await screen.findByText('Login, poi torna a /m/rapportino/po/5')).toBeInTheDocument()
  })

  it('modulo Purchase Order spento: 404', async () => {
    setAuth({ me: { id: 1, is_superuser: false, disabled_modules: ['purchase_orders'] } })
    show('/m/rapportino/po/5')
    expect(await screen.findByText('Questa pagina non esiste')).toBeInTheDocument()
  })

  it('dalla richiesta: precompilati, senza esito né tecnico, «Apparecchio» obbligatorio', async () => {
    show('/m/rapportino')
    fireEvent.click(await screen.findByRole('button', { name: /PO-2026-17/ }))
    fireEvent.click(await screen.findByRole('button', { name: /Medical Imaging srl/ }))
    await screen.findByRole('heading', { name: 'Intervento' })
    expect(screen.queryByText('Esito')).toBeNull()
    expect(screen.queryByLabelText('Tecnico')).toBeNull()
    expect(screen.getByLabelText(/Richiesta di intervento/)).toHaveValue('Monitor guasto')
    expect(screen.getByRole('radio', { name: /Riparazione fuori garanzia/ })).toHaveAttribute('aria-checked', 'true')
    click('Avanti')
    expect(screen.getByRole('heading', { name: 'Intervento' })).toBeInTheDocument()
    expect(screen.getByText("Indica l'apparecchio.")).toBeInTheDocument()
  })

  it('scegliere un apparecchio dall\'elenco riempie il testo', async () => {
    show('/m/rapportino/po/5')
    fireEvent.click(await screen.findByRole('button', { name: /Biotron S\.p\.A\./ }))
    const input = await screen.findByLabelText(/Apparecchio/)
    fireEvent.mouseDown(input)
    fireEvent.click(await screen.findByRole('option', { name: 'CT Philips' }))
    expect(screen.getByLabelText(/Apparecchio/)).toHaveValue('CT Philips')
  })

  it('invio: chiama l\'endpoint del PO con device_text, senza plan/result/tech; poi PDF e bozza cancellata', async () => {
    api.post.mockResolvedValueOnce({ status: 201, data: { id: 9, company: 'biotron', company_label: 'Biotron S.p.A.', number: 31171, pdf_url: '/api/po-report-requests/5/pdf/' } })
    await toSummary()
    expect(localStorage.getItem(KEY)).not.toBeNull()
    expect(screen.queryByText(/Esito/)).toBeNull()
    fireEvent.change(screen.getByLabelText(/Nome e cognome di chi firma/), { target: { value: 'Mario Rossi' } })
    click('Firma del tecnico'); click(/Firma qui: Firma del tecnico/)
    click('Firma del cliente'); click(/Firma qui: Firma del cliente/)
    click('Invia il rapportino')
    expect(await screen.findByText('Rapportino n. 31171 salvato')).toBeInTheDocument()
    const [url, body] = api.post.mock.calls[0]
    expect(url).toBe('/po-report-requests/5/signed-report/')
    expect(body).toMatchObject({ device_text: 'Monitor 24"', company: 'biotron', work_done: 'Sostituito il cavo', intervention_type: 'out_of_warranty', customer_signer_name: 'Mario Rossi' })
    for (const k of ['plan', 'result', 'tech', 'inventory', 'device']) expect(body).not.toHaveProperty(k)
    expect(screen.getByRole('link', { name: 'Apri il PDF' })).toHaveAttribute('href', '/api/po-report-requests/5/pdf/')
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('la bozza del PO è separata da quella delle scadenze', async () => {
    localStorage.setItem(MAINT_KEY, '{"client_uuid":"x"}')
    await toSummary()
    expect(localStorage.getItem(MAINT_KEY)).toBe('{"client_uuid":"x"}')
    expect(JSON.parse(localStorage.getItem(KEY) as string).device_text).toBe('Monitor 24"')
  })

  it('richiesta non più tua (404): messaggio chiaro e ritorno all\'elenco', async () => {
    api.get.mockImplementation(() => Promise.reject({ isAxiosError: true, message: 'x', response: { status: 404, data: {} } }))
    show('/m/rapportino/po/5')
    expect(await screen.findByText('Questa richiesta non è più tua o è già stata chiusa.')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /Torna alle richieste/ }).length).toBeGreaterThan(0)
  })
})
