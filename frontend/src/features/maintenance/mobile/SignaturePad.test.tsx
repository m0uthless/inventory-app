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

  describe('telefono in verticale', () => {
    const origW = window.innerWidth
    const origH = window.innerHeight
    beforeEach(() => {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 })
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 })
    })
    afterEach(() => {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: origW })
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: origH })
    })

    it('ruota il riquadro di 90° e dà al canvas il lato lungo come larghezza', () => {
      // Sullo schermo il canvas ruotato è alto e stretto: 360 × 760.
      HTMLCanvasElement.prototype.getBoundingClientRect = vi.fn(() => ({ left: 15, top: 60, width: 360, height: 760, right: 375, bottom: 820, x: 15, y: 60, toJSON: () => ({}) }))
      render(<SignaturePad title="Firma" onConfirm={vi.fn()} onCancel={vi.fn()} />)
      const dpr = window.devicePixelRatio || 1
      expect(document.querySelector('[data-rotated]')?.getAttribute('data-rotated')).toBe('true')
      expect(canvas().width).toBe(Math.round(760 * dpr))
      expect(canvas().height).toBe(Math.round(360 * dpr))
    })

    it('un tratto lungo lo schermo diventa orizzontale nella firma', () => {
      class PE extends MouseEvent { pointerId: number; constructor(t: string, i?: PointerEventInit) { super(t, i); this.pointerId = i?.pointerId ?? 1 } }
      vi.stubGlobal('PointerEvent', PE)
      HTMLCanvasElement.prototype.getBoundingClientRect = vi.fn(() => ({ left: 15, top: 60, width: 360, height: 760, right: 375, bottom: 820, x: 15, y: 60, toJSON: () => ({}) }))
      render(<SignaturePad title="Firma" onConfirm={vi.fn()} onCancel={vi.fn()} />)
      // Dito che scende lungo lo schermo vicino al bordo destro: per chi gira il telefono
      // è una riga orizzontale in alto.
      fireEvent.pointerDown(canvas(), { clientX: 365, clientY: 100, pointerId: 1 })
      for (let i = 1; i <= 20; i++) fireEvent.pointerMove(canvas(), { clientX: 365, clientY: 100 + i * 30, pointerId: 1 })
      fireEvent.pointerUp(canvas(), { clientX: 365, clientY: 700, pointerId: 1 })
      ctx.drawImage.mockClear()
      fireEvent.click(confirmBtn())
      const [, , , sw, sh] = ctx.drawImage.mock.calls[0] as number[]
      expect(sw).toBeGreaterThan(sh * 5)
    })
  })

  it('mostra le indicazioni sopra e sotto, con il nome di chi firma, senza intercettare il dito', () => {
    render(<SignaturePad title="Firma del cliente" subtitle="Anna Verdi" onConfirm={vi.fn()} onCancel={vi.fn()} />)
    expect(screen.getByText('Firma qui con il dito')).toBeTruthy()
    expect(screen.getAllByText('Anna Verdi').length).toBe(2)
    for (const h of document.querySelectorAll('[data-hint]')) expect(getComputedStyle(h).pointerEvents).toBe('none')
  })

  it('Annulla chiama onCancel', () => {
    const onCancel = vi.fn()
    render(<SignaturePad title="Firma" subtitle="Cliente" onConfirm={vi.fn()} onCancel={onCancel} />)
    expect(screen.getAllByText('Cliente').length).toBeGreaterThan(0)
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
