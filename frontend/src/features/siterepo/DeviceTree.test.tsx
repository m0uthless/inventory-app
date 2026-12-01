import { fireEvent, render, screen } from '@testing-library/react'
import { ThemeProvider } from '@mui/material/styles'
import { describe, expect, it, vi } from 'vitest'

import { DeviceCustomerBlock, VendorPanel } from './DeviceTree'
import { groupDevicesByCustomer } from './deviceRepo'
import type { DeviceListItem } from '../devices/types'
import type { RepoCustomer } from './types'
import { THEME_REGISTRY } from '../../theme/themeRegistry'

const theme = THEME_REGISTRY.default.build('light')
const dev = (id: number, site: number, vendor: string): DeviceListItem => ({
  id, customer: 1, site, site_name: `Ospedale ${site}`, type: 1, type_name: 'TC', status: 1, status_name: 'In uso',
  manufacturer: 1, manufacturer_name: 'Philips', model: `Incisive ${id}`, serial_number: `SN${id}`, inventario: null, vendor, reparto: 'Radiologia',
})
const customer = { id: 1, code: '001', name: 'AUSL Imola', display_name: 'AUSL Imola', primary_contact_name: 'Laura' } as RepoCustomer
const color = () => '#3f7fbf'

describe('Site Repository · Device', () => {
  it('il cliente mostra siti e device, il sito apre i device e il clic apre il device', () => {
    const group = groupDevicesByCustomer([dev(1, 10, 'Philips'), dev(2, 10, 'Biotron'), dev(3, 11, 'Philips')]).get(1)!
    const onOpenDevice = vi.fn()
    const onToggleSite = vi.fn()
    const { rerender } = render(<ThemeProvider theme={theme}><DeviceCustomerBlock c={customer} group={group} open onToggle={vi.fn()} openSites={new Set()} onToggleSite={onToggleSite}
      selectedId={null} vendorColor={color} onOpenDevice={onOpenDevice} onOpenCustomer={vi.fn()} /></ThemeProvider>)
    expect(screen.getByText('2 siti · 3 device')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Ospedale 10'))
    expect(onToggleSite).toHaveBeenCalledWith(10)
    rerender(<ThemeProvider theme={theme}><DeviceCustomerBlock c={customer} group={group} open onToggle={vi.fn()} openSites={new Set([10])} onToggleSite={onToggleSite}
      selectedId={null} vendorColor={color} onOpenDevice={onOpenDevice} onOpenCustomer={vi.fn()} /></ThemeProvider>)
    expect(screen.getByText('SN1')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Philips Incisive 2'))
    expect(onOpenDevice).toHaveBeenCalledWith(expect.objectContaining({ id: 2 }))
  })

  it('il riquadro dei vendor filtra e un secondo clic toglie il filtro', () => {
    const onPick = vi.fn()
    const { rerender } = render(<ThemeProvider theme={theme}><VendorPanel title="Device per vendor" counts={[['Biotron', 2], ['Philips', 5], ['Medical Imaging', 0]]} vendor={null} vendorColor={color} onPick={onPick} /></ThemeProvider>)
    fireEvent.click(screen.getByRole('button', { name: /Philips/ }))
    expect(onPick).toHaveBeenLastCalledWith('Philips')
    expect(screen.getByRole('button', { name: /Medical Imaging/ })).toBeDisabled()
    rerender(<ThemeProvider theme={theme}><VendorPanel title="Device per vendor" counts={[['Biotron', 2], ['Philips', 5]]} vendor="Philips" vendorColor={color} onPick={onPick} /></ThemeProvider>)
    expect(screen.getByRole('button', { name: /Philips/ })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: /Philips/ }))
    expect(onPick).toHaveBeenLastCalledWith(null)
  })
})
