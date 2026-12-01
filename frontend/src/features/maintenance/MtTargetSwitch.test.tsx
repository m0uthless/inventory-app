import { fireEvent, render as rtlRender, renderHook, act, screen } from '@testing-library/react'
import { ThemeProvider } from '@mui/material/styles'
import type { ReactElement, ReactNode } from 'react'
import { createArchieTheme } from '../../theme'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import MtTargetSwitch from './MtTargetSwitch'
import { useMtTarget, useStartSide } from './mtTarget'
import { rowKey, rowName, rowSub, rowTarget } from './mtModel'
import type { TodoRow } from '../../pages/maintenanceTypes'
import { TARGET_LABEL } from '../assets/groupLabels'

let granted = new Set<string>(['device.view_device'])
let side: 'inventory' | 'device' | undefined = undefined
vi.mock('../../auth/AuthProvider', () => ({ useAuth: () => ({ hasPerm: (p: string) => granted.has(p), me: { default_asset_side: side } }) }))

const theme = createArchieTheme('default', 'light')
const Router = ({ children }: { children: ReactNode }) => <MemoryRouter>{children}</MemoryRouter>
const RouterAt = (url: string) => ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={[url]}>{children}</MemoryRouter>
const render = (ui: ReactElement) => { const r = rtlRender(<ThemeProvider theme={theme}>{ui}</ThemeProvider>); return { ...r, rerender: (u: ReactElement) => r.rerender(<ThemeProvider theme={theme}>{u}</ThemeProvider>) } }

beforeEach(() => { localStorage.clear(); granted = new Set(['device.view_device']); side = undefined })

describe('MtTargetSwitch', () => {
  it('mostra le scadute solo sul lato non scelto', () => {
    const { rerender } = render(<MtTargetSwitch value="inventory" onChange={vi.fn()} otherOverdue={3} />)
    expect(screen.getByLabelText('3 scadute')).toBeTruthy()
    expect(screen.getByRole('button', { name: new RegExp(TARGET_LABEL.device) }).textContent).toContain('3')
    rerender(<MtTargetSwitch value="inventory" onChange={vi.fn()} otherOverdue={0} />)
    expect(screen.queryByLabelText(/scadute/)).toBeNull()
  })

  it('clic su Device chiama onChange', () => {
    const onChange = vi.fn()
    render(<MtTargetSwitch value="inventory" onChange={onChange} otherOverdue={0} />)
    fireEvent.click(screen.getByRole('button', { name: new RegExp(TARGET_LABEL.device) }))
    expect(onChange).toHaveBeenCalledWith('device')
  })

  it('parte dal lato predefinito dell\'utente', () => {
    expect(renderHook(() => useMtTarget(), { wrapper: Router }).result.current[0]).toBe('inventory')
    side = 'device'
    expect(renderHook(() => useMtTarget(), { wrapper: Router }).result.current[0]).toBe('device')
  })

  it('useStartSide (Site Repository): predefinito, poi ?lato=', () => {
    side = 'device'
    expect(renderHook(() => useStartSide(), { wrapper: Router }).result.current).toBe('device')
    expect(renderHook(() => useStartSide(), { wrapper: RouterAt('/siterepo?lato=inventory') }).result.current).toBe('inventory')
  })

  it('?lato= nell\'indirizzo vince sul predefinito', () => {
    side = 'device'
    expect(renderHook(() => useMtTarget(), { wrapper: RouterAt('/maintenance?lato=inventory') }).result.current[0]).toBe('inventory')
  })

  it('il cambio vale solo per la visita: rientrando si riparte dal predefinito', () => {
    side = 'device'
    const { result } = renderHook(() => useMtTarget(), { wrapper: Router })
    act(() => result.current[1]('inventory'))
    expect(result.current[0]).toBe('inventory')
    expect(renderHook(() => useMtTarget(), { wrapper: Router }).result.current[0]).toBe('device')
    expect(localStorage.length).toBe(0)
  })

  it('arrivati con ?lato=, il cambio a mano non viene annullato', () => {
    side = 'device'
    const { result } = renderHook(() => useMtTarget(), { wrapper: RouterAt('/maintenance?lato=device') })
    act(() => result.current[1]('inventory'))
    expect(result.current[0]).toBe('inventory')
  })

  it('senza il permesso sui device resta sugli inventari anche con predefinito Device', () => {
    side = 'device'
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
