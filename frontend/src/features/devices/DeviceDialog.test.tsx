import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ThemeProvider } from '@mui/material/styles'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import DeviceDialog from './DeviceDialog'
import { THEME_REGISTRY } from '../../theme/themeRegistry'

const theme = THEME_REGISTRY.default.build('light')
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }))
vi.mock('@shared/api/client', () => ({ api }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }))
vi.mock('@shared/ui/toast', () => ({ useToast: () => toast }))

const LOOKUPS: Record<string, unknown> = {
  '/vendors/': ['Biotron', 'Philips'],
  '/sites/': [{ id: 3, name: 'Ospedale' }],
  '/device-types/': [{ id: 1, name: 'CT' }],
  '/device-statuses/': [{ id: 2, name: 'Attivo' }],
  '/device-manufacturers/': [],
}

const pick = (pill: string, option: string) => {
  fireEvent.click(screen.getByRole('button', { name: pill }))
  fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: option }))
}

describe('DeviceDialog · vendor obbligatorio', () => {
  beforeEach(() => {
    Object.values(api).forEach((f) => f.mockReset())
    api.get.mockImplementation((u: string) => Promise.resolve({ data: LOOKUPS[u] ?? [] }))
    api.post.mockResolvedValue({ data: { id: 9 } })
  })

  const show = () => render(<ThemeProvider theme={theme}><DeviceDialog open customerId={5} onClose={vi.fn()} onSaved={vi.fn()} /></ThemeProvider>)

  it('senza vendor non salva', async () => {
    show()
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/vendors/'))
    pick('Sito', 'Ospedale'); pick('Tipo', 'CT'); pick('Stato', 'Attivo')
    fireEvent.click(screen.getByRole('button', { name: 'Crea device' }))
    expect(await screen.findByText('Vendor: Scegli il vendor.')).toBeInTheDocument()
    expect(api.post).not.toHaveBeenCalled()
  })

  it('con vendor e dove si trova invia il nome del vendor', async () => {
    show()
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/vendors/'))
    pick('Sito', 'Ospedale'); pick('Tipo', 'CT'); pick('Stato', 'Attivo'); pick('Vendor', 'Philips')
    fireEvent.change(screen.getByLabelText('Reparto'), { target: { value: 'Radiologia' } })
    fireEvent.click(screen.getByRole('button', { name: 'Crea device' }))
    await waitFor(() => expect(api.post).toHaveBeenCalled())
    const [url, body] = api.post.mock.calls[0]
    expect(url).toBe('/devices/')
    expect(body).toMatchObject({ customer: 5, vendor: 'Philips', reparto: 'Radiologia' })
    expect(body).not.toHaveProperty('inventario')
  })
})
