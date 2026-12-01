import { act, fireEvent, render, screen } from '@testing-library/react'
import { ThemeProvider } from '@mui/material/styles'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createArchieTheme } from '../theme'
import NotificationsBell from './NotificationsBell'

const theme = createArchieTheme('default', 'light')
const nav = vi.fn()
const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
const mq = vi.hoisted(() => ({ phone: false }))
vi.mock('@shared/api/client', () => ({ api: apiMock }))
vi.mock('@shared/ui/toast', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }))
vi.mock('../features/settings/publicSettings', () => ({ usePublicSettings: () => ({ maintenance_notify_window_days: 30 }), giorni: (n: number) => `${n} giorni` }))
vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,AAAA') } }))
vi.mock('react-router-dom', async (orig) => ({ ...(await orig<typeof import('react-router-dom')>()), useNavigate: () => nav }))
vi.mock('@mui/material', async (orig) => ({ ...(await orig<typeof import('@mui/material')>()), useMediaQuery: () => mq.phone }))

const notif = {
  id: 1, notification_type: 'po_report_request', title: "Rapporto d'intervento da fare", subtitle: 'AUSL · PO-1',
  link: '/m/rapportino/po/9', event_date: '2026-11-24', is_read: false, read_at: null, created_at: '2026-11-24T10:00:00Z',
}

const open = async () => {
  await act(async () => { render(<ThemeProvider theme={theme}><MemoryRouter><NotificationsBell enabled /></MemoryRouter></ThemeProvider>) })
  fireEvent.click(await screen.findByRole('button', { name: /notific/i }))
  const item = await screen.findByText("Rapporto d'intervento da fare")
  await act(async () => { fireEvent.click(item) })
}

describe('NotificationsBell — rapportino da fare', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    apiMock.get.mockResolvedValue({ data: { results: [notif] } })
    apiMock.post.mockResolvedValue({ data: {} })
  })

  it('dal PC propone il QR della pagina del telefono invece di aprirla', async () => {
    mq.phone = false
    await open()
    expect(await screen.findByText('Compila sul telefono')).toBeInTheDocument()
    expect((screen.getByLabelText('Link') as HTMLInputElement).value).toBe(`${window.location.origin}/m/rapportino/po/9`)
    expect(nav).not.toHaveBeenCalled()
  })

  it('dal telefono apre direttamente la pagina', async () => {
    mq.phone = true
    await open()
    expect(nav).toHaveBeenCalledWith('/m/rapportino/po/9')
    expect(screen.queryByText('Compila sul telefono')).not.toBeInTheDocument()
  })
})
