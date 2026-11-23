import { fireEvent, render as rtlRender, renderHook, act, screen } from '@testing-library/react'
import { ThemeProvider } from '@mui/material/styles'
import type { ReactElement, ReactNode } from 'react'
import { createArchieTheme } from '../../theme'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import MtTargetSwitch from './MtTargetSwitch'
import { MT_TARGET_KEY, useMtTarget } from './mtTarget'
import { rowKey, rowName, rowSub, rowTarget } from './mtModel'
import type { TodoRow } from '../../pages/maintenanceTypes'

let granted = new Set<string>(['device.view_device'])
vi.mock('../../auth/AuthProvider', () => ({ useAuth: () => ({ hasPerm: (p: string) => granted.has(p) }) }))

const theme = createArchieTheme('default', 'light')
const Router = ({ children }: { children: ReactNode }) => <MemoryRouter>{children}</MemoryRouter>
const RouterAt = (url: string) => ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={[url]}>{children}</MemoryRouter>
const render = (ui: ReactElement) => { const r = rtlRender(<ThemeProvider theme={theme}>{ui}</ThemeProvider>); return { ...r, rerender: (u: ReactElement) => r.rerender(<ThemeProvider theme={theme}>{u}</ThemeProvider>) } }

beforeEach(() => { localStorage.clear(); granted = new Set(['device.view_device']) })

describe('MtTargetSwitch', () => {
  it('mostra le scadute solo sul lato non scelto', () => {
    const { rerender } = render(<MtTargetSwitch value="inventory" onChange={vi.fn()} otherOverdue={3} />)
    expect(screen.getByLabelText('3 scadute')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Device/ }).textContent).toContain('3')
    rerender(<MtTargetSwitch value="inventory" onChange={vi.fn()} otherOverdue={0} />)
    expect(screen.queryByLabelText(/scadute/)).toBeNull()
  })

  it('clic su Device chiama onChange', () => {
    const onChange = vi.fn()
    render(<MtTargetSwitch value="inventory" onChange={onChange} otherOverdue={0} />)
    fireEvent.click(screen.getByRole('button', { name: /Device/ }))
    expect(onChange).toHaveBeenCalledWith('device')
  })

  it('useMtTarget ricorda la scelta nel browser', () => {
    const { result } = renderHook(() => useMtTarget(), { wrapper: Router })
    expect(result.current[0]).toBe('inventory')
    act(() => result.current[1]('device'))
    expect(result.current[0]).toBe('device')
    expect(localStorage.getItem(MT_TARGET_KEY)).toBe('device')
    expect(renderHook(() => useMtTarget(), { wrapper: Router }).result.current[0]).toBe('device')
  })

  it('?lato= nell\'indirizzo vince sulla scelta ricordata e la ricorda', () => {
    localStorage.setItem(MT_TARGET_KEY, 'inventory')
    expect(renderHook(() => useMtTarget(), { wrapper: RouterAt('/maintenance?lato=device') }).result.current[0]).toBe('device')
    expect(localStorage.getItem(MT_TARGET_KEY)).toBe('device')
  })

  it('senza il permesso sui device resta sugli inventari', () => {
    localStorage.setItem(MT_TARGET_KEY, 'device')
    granted = new Set()
    expect(renderHook(() => useMtTarget(), { wrapper: Router }).result.current[0]).toBe('inventory')
  })
})

describe('righe di inventari e device', () => {
  const inv = { target: 'inventory', plan_id: 3, inventory_id: 7, inventory_name: 'SRV-1', knumber: 'K-1', hostname: 'srv1' } as TodoRow
  const dev = { target: 'device', plan_id: 3, device_id: 7, device_label: 'TC Siemens', serial_number: '108341', reparto: 'Radiologia', room: 'Sala TC' } as TodoRow
  it('chiavi distinte e testi giusti', () => {
    expect(rowKey(inv)).toBe('3-7')
    expect(rowKey(dev)).toBe('3-d7')
    expect(rowName(dev)).toBe('TC Siemens')
    expect(rowSub(dev)).toBe('SN 108341 · Radiologia › Sala TC')
    expect(rowSub(inv)).toBe('K-1 · srv1')
    expect(rowTarget(dev)).toEqual({ device: 7 })
    expect(rowTarget(inv)).toEqual({ inventory: 7 })
  })
})
