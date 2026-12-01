import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ThemeProvider } from '@mui/material/styles'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import AppSettings from './AppSettings'
import { THEME_REGISTRY } from '../theme/themeRegistry'

const theme = THEME_REGISTRY.default.build('light')
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
const auth = vi.hoisted(() => ({ allowed: true }))
vi.mock('@shared/api/client', () => ({ api }))
vi.mock('@shared/ui/toast', () => ({ useToast: () => toast }))
vi.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ me: { id: 1, is_superuser: false }, loading: false, hasPerm: (p: string) => auth.allowed && p === 'core.manage_app_settings' }) }))

const data = (emails = 'contratti@biotron.it; amministrazione@biotron.it', days = 90, every = 10, vendors = ['Biotron', 'Philips', 'Medical Imaging']) => ({
  sections: [{ key: 'general', label: 'Anagrafiche', settings: [
    { key: 'general.vendors', label: 'Vendor', kind: 'lines', value: vendors, default: ['Biotron', 'Philips', 'Medical Imaging'], min: null, max: 50 },
  ] }, { key: 'contracts', label: 'Contratti', settings: [
    { key: 'contracts.reminder_emails', label: "Indirizzi dell'ufficio", kind: 'emails', value: emails, default: '', min: null, max: null },
    { key: 'contracts.reminder_default_days', label: 'Avviso predefinito per i nuovi contratti', kind: 'int', value: days, default: 90, min: 1, max: 365 },
    { key: 'contracts.reminder_every_days', label: 'Ripeti il promemoria ogni', kind: 'int', value: every, default: 10, min: 1, max: 60 },
  ] }, { key: 'maintenance', label: 'Manutenzione', settings: [
    { key: 'maintenance.office_emails', label: "Indirizzi dell'ufficio", kind: 'emails', value: '', default: '', min: null, max: null },
    { key: 'maintenance.office_window_days', label: "Finestra dell'email all'ufficio", kind: 'int', value: 30, default: 30, min: 1, max: 365, unit: 'giorni', help: 'Quanti giorni avanti.' },
  ] }, { key: 'issues', label: 'Issue', settings: [
    { key: 'issues.autoclose_days', label: 'Chiusura automatica delle risolte dopo', kind: 'int', value: 2, default: 2, min: 1, max: 30, unit: 'giorni', help: 'Dopo la risoluzione.' },
    { key: 'issues.waiting_reasons', label: "Motivi dell'attesa", kind: 'lines', value: ['Philips', 'Elco'], default: ['Philips'], min: null, max: 20, unit: '', help: 'Una voce per riga.' },
  ] }, { key: 'uploads', label: 'Allegati', help: 'Tetto 25 MB per tutti i tipi.', settings: [
    { key: 'uploads.issue_max_mb', label: 'Issue', kind: 'int', value: 25, default: 25, min: 1, max: 25, unit: 'MB', help: '' },
  ] }],
})

const show = () => render(<ThemeProvider theme={theme}><MemoryRouter><AppSettings /></MemoryRouter></ThemeProvider>)

describe('Impostazioni di Archie', () => {
  beforeEach(() => {
    Object.values(api).forEach((f) => f.mockReset()); toast.success.mockReset(); toast.error.mockReset(); auth.allowed = true
    api.get.mockResolvedValue({ data: data() })
  })

  it('mostra gli indirizzi dell\'ufficio come etichette', async () => {
    show()
    expect(await screen.findByText('contratti@biotron.it')).toBeInTheDocument()
    expect(screen.getByText('amministrazione@biotron.it')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '90 giorni' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('una modifica accende la barra di salvataggio e salva solo le chiavi cambiate', async () => {
    api.patch.mockResolvedValue({ data: data('contratti@biotron.it', 90, 7) })
    show()
    const every = await screen.findByLabelText('Ripeti il promemoria ogni')
    fireEvent.change(every, { target: { value: '7' } })
    expect(screen.getByText('1 modifica da salvare')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Salva' }))
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/app-settings/', { 'contracts.reminder_every_days': 7 }))
    expect(toast.success).toHaveBeenCalledWith('Impostazioni salvate')
  })

  it('un indirizzo non valido blocca il salvataggio', async () => {
    show()
    const box = await screen.findByLabelText("Indirizzi dell'ufficio")
    fireEvent.change(box, { target: { value: 'a@x.it; nonvalida' } })
    expect(screen.getByText('Questo indirizzo non è valido: nonvalida')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Salva' })).toBeDisabled()
  })

  it('l\'avviso predefinito si sceglie dalle pastiglie', async () => {
    show()
    fireEvent.click(await screen.findByRole('button', { name: '60 giorni' }))
    expect(screen.getByRole('button', { name: '60 giorni' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('1 modifica da salvare')).toBeInTheDocument()
  })

  it('manda l\'email di prova all\'ufficio', async () => {
    api.post.mockResolvedValue({ data: { sent_to: ['contratti@biotron.it', 'amministrazione@biotron.it'] } })
    show()
    fireEvent.click(await screen.findByRole('button', { name: "Manda un'email di prova all'ufficio" }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/app-settings/contracts/test-email/'))
    expect(toast.success).toHaveBeenCalledWith('Email di prova inviata a 2 indirizzi')
  })

  it('senza permesso la pagina non esiste', async () => {
    auth.allowed = false
    show()
    expect(await screen.findByText('Questa pagina non esiste')).toBeInTheDocument()
    expect(api.get).not.toHaveBeenCalled()
  })

  it('Manutenzione: gli indirizzi per le scadenze si salvano come testo', async () => {
    api.patch.mockResolvedValue({ data: data() })
    show()
    const field = await screen.findByLabelText('Indirizzi per le scadenze')
    fireEvent.change(field, { target: { value: 'manutenzione@biotron.it' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salva' }))
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/app-settings/', { 'maintenance.office_emails': 'manutenzione@biotron.it' }))
  })

  it('Manutenzione: un indirizzo non valido blocca il salvataggio', async () => {
    show()
    fireEvent.change(await screen.findByLabelText('Indirizzi per le scadenze'), { target: { value: 'non-una-email' } })
    expect(screen.getByRole('button', { name: 'Salva' })).toBeDisabled()
  })

  it('Anagrafiche: l\'elenco Vendor una voce per riga, con le etichette', async () => {
    show()
    const box = await screen.findByLabelText('Vendor')
    expect(box).toHaveValue('Biotron\nPhilips\nMedical Imaging')
    expect(screen.getByRole('button', { name: /Anagrafiche/ })).toBeInTheDocument()
    expect(screen.getByText('Medical Imaging')).toBeInTheDocument()
  })

  it('Anagrafiche: salva l\'elenco come testo e mostra le voci normalizzate', async () => {
    api.patch.mockResolvedValue({ data: data(undefined, 90, 10, ['Biotron', 'Philips']) })
    show()
    const box = await screen.findByLabelText('Vendor')
    fireEvent.change(box, { target: { value: 'Biotron\nPhilips\nphilips\n' } })
    expect(screen.getAllByText('Philips')).toHaveLength(1)
    expect(screen.getByText('1 modifica da salvare')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Salva' }))
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/app-settings/', { 'general.vendors': 'Biotron\nPhilips\nphilips\n' }))
  })

  it('Anagrafiche: elenco vuoto blocca il salvataggio', async () => {
    show()
    const box = await screen.findByLabelText('Vendor')
    fireEvent.change(box, { target: { value: '  \n' } })
    expect(screen.getByText('Serve almeno una voce.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Salva' })).toBeDisabled()
  })

  it('sezioni nuove: Issue e Allegati con le voci, unità e aiuto', async () => {
    show()
    expect(await screen.findByRole('heading', { name: 'Issue' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Allegati' })).toBeInTheDocument()
    expect(screen.getByLabelText('Chiusura automatica delle risolte dopo')).toHaveValue(2)
    expect(screen.getByText('Dopo la risoluzione.')).toBeInTheDocument()
    expect(screen.getByText('Tetto 25 MB per tutti i tipi.')).toBeInTheDocument()
    expect(screen.getAllByText('giorni').length).toBeGreaterThan(0)
    expect(screen.getByText(/prossimi 30 giorni/)).toBeInTheDocument()
  })

  it('un numero cambiato si salva col suo tipo', async () => {
    api.patch.mockResolvedValue({ data: data() })
    show()
    fireEvent.change(await screen.findByLabelText('Chiusura automatica delle risolte dopo'), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salva' }))
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/app-settings/', { 'issues.autoclose_days': 5 }))
  })

  it('fuori dai limiti non si salva', async () => {
    show()
    fireEvent.change(await screen.findByRole('spinbutton', { name: 'Issue' }), { target: { value: '40' } })
    expect(screen.getByText('Tra 1 e 25 MB.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Salva' })).toBeDisabled()
  })

  it('i motivi dell\'attesa si modificano come i vendor', async () => {
    api.patch.mockResolvedValue({ data: data() })
    show()
    fireEvent.change(await screen.findByLabelText("Motivi dell'attesa"), { target: { value: 'Philips\nSiemens' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salva' }))
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/app-settings/', { 'issues.waiting_reasons': 'Philips\nSiemens' }))
  })
})
