import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { ThemeProvider } from '@mui/material/styles'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }))
const perms = vi.hoisted(() => ({ staff: false }))
vi.mock('@shared/api/client', () => ({ api }))
vi.mock('@shared/ui/toast', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }))
vi.mock('../../../auth/AuthProvider', () => ({ useAuth: () => ({ hasPerm: () => perms.staff }) }))

import AnnouncementsWidget from './AnnouncementsWidget'
import { THEME_REGISTRY } from '../../../theme/themeRegistry'

const theme = THEME_REGISTRY.default.build('light')
const ITEMS = [
  { id: 1, title: 'Note spese entro venerdì', body: 'Prima riga delle note.\nSeconda riga, solo nella lettura.', category: 'warning', created_by_name: 'Laura Bianchi', created_at: '2026-11-24T09:00:00Z' },
  { id: 2, title: 'Manutenzione VPN Romagna', body: 'Sabato dalle 7 alle 9.\nUsate l’accesso di riserva.', category: 'maintenance', created_by_name: 'Marco Bassi', created_at: '2026-11-20T09:00:00Z' },
]

const show = async () => {
  await act(async () => { render(<ThemeProvider theme={theme}><MemoryRouter><AnnouncementsWidget /></MemoryRouter></ThemeProvider>) })
}

describe('AnnouncementsWidget · Bacheca con lettura', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    perms.staff = false
    api.get.mockResolvedValue({ data: { results: ITEMS } })
  })

  it('elenca titolo e prima riga di ogni comunicazione, non solo della più nuova', async () => {
    await show()
    expect(screen.getByText('Note spese entro venerdì')).toBeInTheDocument()
    expect(screen.getByText('Prima riga delle note.')).toBeInTheDocument()
    expect(screen.getByText('Sabato dalle 7 alle 9.')).toBeInTheDocument()
    expect(screen.queryByText(/Seconda riga/)).not.toBeInTheDocument()
  })

  it('un clic apre la comunicazione intera nel widget e «Tutte» torna all’elenco', async () => {
    await show()
    fireEvent.click(screen.getByRole('button', { name: 'Leggi: Manutenzione VPN Romagna' }))
    const reader = await screen.findByRole('region', { name: 'Comunicazione: Manutenzione VPN Romagna' })
    expect(within(reader).getByText(/Usate l’accesso di riserva/)).toBeInTheDocument()
    expect(within(reader).getByText(/Marco Bassi/)).toBeInTheDocument()
    vi.useFakeTimers()
    fireEvent.click(within(reader).getByRole('button', { name: 'Torna a tutte le comunicazioni' }))
    act(() => { vi.advanceTimersByTime(300) })
    vi.useRealTimers()
    expect(screen.queryByRole('region', { name: /Comunicazione:/ })).not.toBeInTheDocument()
  })

  it('senza permesso nessuna azione, né nell’elenco né nella lettura', async () => {
    await show()
    expect(screen.queryByRole('button', { name: 'Nuova comunicazione' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Leggi: Note spese entro venerdì' }))
    await screen.findByRole('region', { name: 'Comunicazione: Note spese entro venerdì' })
    expect(screen.queryByRole('button', { name: /Modifica/ })).not.toBeInTheDocument()
  })

  it('lo staff modifica e salva dalla lettura', async () => {
    perms.staff = true
    api.patch.mockResolvedValue({ data: {} })
    await show()
    fireEvent.click(screen.getByRole('button', { name: 'Leggi: Note spese entro venerdì' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Modifica Note spese entro venerdì' }))
    fireEvent.change(screen.getByLabelText('Titolo'), { target: { value: 'Note spese entro giovedì' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Pubblica' })) })
    expect(api.patch).toHaveBeenCalledWith('/announcements/1/', expect.objectContaining({ title: 'Note spese entro giovedì' }))
  })
})
