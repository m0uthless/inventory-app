import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ThemeProvider } from '@mui/material/styles'
import { describe, expect, it, vi } from 'vitest'

import { CreateGroupDialog } from './usersUi'
import { THEME_REGISTRY } from '../../theme/themeRegistry'
import { overrideTipOf } from '../maintenance/mtModel'

const theme = THEME_REGISTRY.default.build('light')
const api = vi.hoisted(() => ({ post: vi.fn() }))
vi.mock('@shared/api/client', () => ({ api }))
vi.mock('@shared/ui/toast', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }))

describe('Duplica gruppo', () => {
  it('il gruppo duplicato porta anche il lato predefinito', async () => {
    api.post.mockResolvedValue({ data: { id: 9, name: 'Device 2', user_count: 0, permissions_state: { modules: {}, extra_permissions: [] } } })
    const copyFrom = { id: 3, name: 'Device', user_count: 4, permissions_state: { modules: {}, extra_permissions: [] }, default_asset_side: 'device' as const }
    render(<ThemeProvider theme={theme}><CreateGroupDialog open onClose={vi.fn()} onCreated={vi.fn()} copyFrom={copyFrom} modules={[]} /></ThemeProvider>)
    fireEvent.click(screen.getByRole('button', { name: /Duplica|Crea/ }))
    await waitFor(() => expect(api.post).toHaveBeenCalled())
    expect(api.post.mock.calls[0][1]).toMatchObject({ default_asset_side: 'device' })
  })
})

describe('Suggerimento della scadenza modificata', () => {
  it('dice «device» sulle righe dei device', () => {
    expect(overrideTipOf('2027-01-10', '2026-12-01', 'device')).toContain('questo device')
    expect(overrideTipOf('2027-01-10', '2026-12-01')).toContain('questo inventario')
  })
})
