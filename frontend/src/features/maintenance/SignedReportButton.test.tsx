import { fireEvent, render, screen } from '@testing-library/react'
import { ThemeProvider } from '@mui/material/styles'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createArchieTheme } from '../../theme'
import SignedReportButton from './SignedReportButton'

vi.mock('@shared/ui/toast', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }))

const theme = createArchieTheme('default', 'light')
const wrap = () => render(
  <ThemeProvider theme={theme}>
    <MemoryRouter initialEntries={['/maintenance']}>
      <Routes>
        <Route path="/maintenance" element={<SignedReportButton path="/m/rapportino/5/inventory/12" />} />
        <Route path="/m/rapportino/:planId/:target/:targetId" element={<p>pagina del rapportino</p>} />
      </Routes>
    </MemoryRouter>
  </ThemeProvider>,
)

function screenIs(phone: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: phone, media: q, onchange: null,
    addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
  }))
}

afterEach(() => { vi.unstubAllGlobals() })

describe('SignedReportButton', () => {
  it('sul telefono porta direttamente alla pagina del rapportino', () => {
    screenIs(true)
    wrap()
    fireEvent.click(screen.getByRole('button', { name: 'Compila e firma' }))
    expect(screen.getByText('pagina del rapportino')).toBeTruthy()
  })

  it('sul PC apre il QR con il link', async () => {
    screenIs(false)
    wrap()
    fireEvent.click(screen.getByRole('button', { name: 'Compila e firma' }))
    const link = await screen.findByLabelText('Link')
    expect((link as HTMLInputElement).value).toBe(`${window.location.origin}/m/rapportino/5/inventory/12`)
  })
})
