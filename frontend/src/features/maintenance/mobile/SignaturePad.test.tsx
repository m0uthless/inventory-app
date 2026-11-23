import { act, fireEvent, render as rtlRender, screen } from '@testing-library/react'
import { ThemeProvider } from '@mui/material/styles'
import type { ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createArchieTheme } from '../../../theme'
import SignaturePad from './SignaturePad'

const theme = createArchieTheme('default', 'light')
const render = (ui: ReactElement) => rtlRender(<ThemeProvider theme={theme}>{ui}</ThemeProvider>)

const ctx = {
  clearRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(),
  arc: vi.fn(), fill: vi.fn(), drawImage: vi.fn(), setTransform: vi.fn(), scale: vi.fn(),
  lineWidth: 0, lineCap: '', lineJoin: '', strokeStyle: '', fillStyle: '',
}

const origRect = HTMLCanvasElement.prototype.getBoundingClientRect

afterEach(() => {
  vi.unstubAllGlobals()
  HTMLCanvasElement.prototype.getBoundingClientRect = origRect
})

beforeEach(() => {
  vi.clearAllMocks()
  HTMLCanvasElement.prototype.getContext = vi.fn(() => ctx) as never
  HTMLCanvasElement.prototype.toDataURL = vi.fn(() => 'data:image/png;base64,AAAA')
  HTMLCanvasElement.prototype.setPointerCapture = vi.fn()
  HTMLCanvasElement.prototype.releasePointerCapture = vi.fn()
})

const canvas = () => document.querySelector('canvas') as HTMLCanvasElement
const confirmBtn = () => screen.getByRole('button', { name: 'Conferma' }) as HTMLButtonElement
const pt = (x: number, y: number) => ({ clientX: x, clientY: y, pointerId: 1 })
function stroke(n: number) {
  fireEvent.pointerDown(canvas(), pt(0, 0))
  for (let i = 1; i <= n; i++) fireEvent.pointerMove(canvas(), pt(i * 3, i * 2))
  fireEvent.pointerUp(canvas(), pt(n * 3, n * 2))
}

describe('SignaturePad', () => {
  it('il canvas ha touch-action none', () => {
    render(<SignaturePad title="Firma" onConfirm={vi.fn()} onCancel={vi.fn()} />)
    expect(canvas().style.touchAction).toBe('none')
  })

  it('Conferma è disabilitato all\'inizio e dopo un tocco singolo', () => {
    render(<SignaturePad title="Firma" onConfirm={vi.fn()} onCancel={vi.fn()} />)
    expect(confirmBtn().disabled).toBe(true)
    fireEvent.pointerDown(canvas(), pt(5, 5))
    fireEvent.pointerUp(canvas(), pt(5, 5))
    expect(confirmBtn().disabled).toBe(true)
  })

  it('si abilita dopo un tratto lungo e Cancella lo disabilita', () => {
    render(<SignaturePad title="Firma" onConfirm={vi.fn()} onCancel={vi.fn()} />)
    stroke(20)
    expect(confirmBtn().disabled).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Cancella' }))
    expect(confirmBtn().disabled).toBe(true)
  })

  it('onConfirm riceve un data URL PNG', () => {
    const onConfirm = vi.fn()
    render(<SignaturePad title="Firma" onConfirm={onConfirm} onCancel={vi.fn()} />)
    stroke(20)
    fireEvent.click(confirmBtn())
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onConfirm.mock.calls[0][0]).toMatch(/^data:image\/png/)
  })

  it('esporta solo il riquadro attorno al tratto, non tutto il canvas', () => {
    // jsdom non ha PointerEvent: senza, clientX/clientY non arrivano al componente.
    class PE extends MouseEvent { pointerId: number; constructor(t: string, i?: PointerEventInit) { super(t, i); this.pointerId = i?.pointerId ?? 1 } }
    vi.stubGlobal('PointerEvent', PE)
    HTMLCanvasElement.prototype.getBoundingClientRect = vi.fn(() => ({ left: 0, top: 0, width: 400, height: 800, right: 400, bottom: 800, x: 0, y: 0, toJSON: () => ({}) }))
    render(<SignaturePad title="Firma" onConfirm={vi.fn()} onCancel={vi.fn()} />)
    act(() => { window.dispatchEvent(new Event('resize')) })
    stroke(20) // da (0,0) a (60,40)
    ctx.drawImage.mockClear()
    fireEvent.click(confirmBtn())
    const [, sx, sy, sw, sh] = ctx.drawImage.mock.calls[0] as number[]
    expect(sx).toBe(0)
    expect(sy).toBe(0)
    expect(sw).toBeLessThan(120)
    expect(sh).toBeLessThan(120)
  })

  it('Annulla chiama onCancel', () => {
    const onCancel = vi.fn()
    render(<SignaturePad title="Firma" subtitle="Cliente" onConfirm={vi.fn()} onCancel={onCancel} />)
    expect(screen.getByText('Cliente')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Annulla' }))
    expect(onCancel).toHaveBeenCalled()
  })

  it('dopo un resize mantiene la firma, ridimensiona il canvas e aggiorna la scala', () => {
    let notify: () => void = () => {}
    class RO { constructor(cb: () => void) { notify = cb } observe() {} disconnect() {} }
    vi.stubGlobal('ResizeObserver', RO)
    let rect = { width: 400, height: 200, left: 0, top: 0 }
    HTMLCanvasElement.prototype.getBoundingClientRect = vi.fn(() => rect as DOMRect)
    render(<SignaturePad title="Firma" onConfirm={vi.fn()} onCancel={vi.fn()} />)
    stroke(20)
    expect(confirmBtn().disabled).toBe(false)
    const before = canvas().width
    ctx.setTransform.mockClear()
    rect = { width: 200, height: 400, left: 0, top: 0 }
    act(() => notify())
    expect(canvas().width).toBe(Math.round(200 * (window.devicePixelRatio || 1)))
    expect(canvas().width).not.toBe(before)
    expect(ctx.setTransform).toHaveBeenCalled()
    expect(confirmBtn().disabled).toBe(false)
  })
})
