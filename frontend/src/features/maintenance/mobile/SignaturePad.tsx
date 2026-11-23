import { useCallback, useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { Box, Button, Dialog, Stack, Typography, useTheme } from '@mui/material'

/** Sotto questo numero di punti il tratto non è una firma: «Conferma» resta disabilitato. */
export const MIN_STROKE_POINTS = 15
/** Larghezza massima del PNG esportato (il server accetta fino a 4000 px e 300 KB). */
const MAX_EXPORT_WIDTH = 1200
const LINE_WIDTH = 2.5

type Props = {
  title: string
  subtitle?: string
  onConfirm: (pngDataUrl: string) => void
  onCancel: () => void
}

export default function SignaturePad({ title, subtitle, onConfirm, onCancel }: Props) {
  const theme = useTheme()
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const observer = useRef<ResizeObserver | null>(null)
  const size = useRef({ w: 1, h: 1 })
  // Tratti normalizzati (0..1 del riquadro): rotazione e resize li ridisegnano in scala.
  const strokes = useRef<Array<Array<{ x: number; y: number }>>>([])
  const drawing = useRef(false)
  const [ready, setReady] = useState(false)

  const style = (ctx: CanvasRenderingContext2D) => {
    ctx.lineWidth = LINE_WIDTH
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#000'
    ctx.fillStyle = '#000'
  }

  const redraw = useCallback(() => {
    const el = canvasRef.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx) return
    const { w, h } = size.current
    ctx.clearRect(0, 0, w, h)
    style(ctx)
    for (const st of strokes.current) {
      if (st.length === 1) {
        ctx.beginPath()
        ctx.arc(st[0].x * w, st[0].y * h, LINE_WIDTH / 2, 0, Math.PI * 2)
        ctx.fill()
        continue
      }
      ctx.beginPath()
      ctx.moveTo(st[0].x * w, st[0].y * h)
      for (const p of st.slice(1)) ctx.lineTo(p.x * w, p.y * h)
      ctx.stroke()
    }
  }, [])

  const measure = useCallback(() => {
    const el = canvasRef.current
    if (!el) return
    const dpr = window.devicePixelRatio || 1
    const rect = el.getBoundingClientRect()
    size.current = { w: Math.max(1, rect.width), h: Math.max(1, rect.height) }
    el.width = Math.max(1, Math.round(rect.width * dpr))
    el.height = Math.max(1, Math.round(rect.height * dpr))
    el.getContext('2d')?.setTransform(dpr, 0, 0, dpr, 0, 0)
    redraw()
  }, [redraw])

  // Il canvas vive nel portale del Dialog: ref a callback, non effect.
  const setCanvas = useCallback((el: HTMLCanvasElement | null) => {
    observer.current?.disconnect()
    observer.current = null
    canvasRef.current = el
    if (!el) return
    measure()
    if (typeof ResizeObserver !== 'undefined') {
      observer.current = new ResizeObserver(measure)
      observer.current.observe(el)
    }
  }, [measure])

  useEffect(() => {
    if (typeof ResizeObserver !== 'undefined') return
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [measure])

  const pos = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: (e.clientX - r.left) / size.current.w, y: (e.clientY - r.top) / size.current.h }
  }

  const onDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId)
    drawing.current = true
    strokes.current.push([pos(e)])
    redraw()
  }

  const onMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return
    const st = strokes.current[strokes.current.length - 1]
    const ctx = e.currentTarget.getContext('2d')
    const prev = st[st.length - 1]
    const p = pos(e)
    st.push(p)
    if (!ctx) return
    const { w, h } = size.current
    style(ctx)
    ctx.beginPath()
    ctx.moveTo(prev.x * w, prev.y * h)
    ctx.lineTo(p.x * w, p.y * h)
    ctx.stroke()
  }

  const onUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return
    drawing.current = false
    e.currentTarget.releasePointerCapture?.(e.pointerId)
    const total = strokes.current.reduce((n, st) => n + st.length, 0)
    if (total >= MIN_STROKE_POINTS) setReady(true)
  }

  const clear = () => {
    strokes.current = []
    redraw()
    setReady(false)
  }

  const confirm = () => {
    const el = canvasRef.current
    if (!el) return
    // Ritaglio attorno al tratto: senza, il bianco del riquadro (alto e stretto sul telefono)
    // rimpicciolisce la firma nel PDF, che la adatta al proprio riquadro.
    const pts = strokes.current.flat()
    const pad = Math.ceil(LINE_WIDTH * (window.devicePixelRatio || 1) * 4)
    const xs = pts.map((p) => p.x * el.width)
    const ys = pts.map((p) => p.y * el.height)
    const sx = Math.max(0, Math.floor(Math.min(...xs)) - pad)
    const sy = Math.max(0, Math.floor(Math.min(...ys)) - pad)
    const sw = Math.max(1, Math.min(el.width, Math.ceil(Math.max(...xs)) + pad) - sx)
    const sh = Math.max(1, Math.min(el.height, Math.ceil(Math.max(...ys)) + pad) - sy)
    const scale = Math.min(1, MAX_EXPORT_WIDTH / sw)
    const out = document.createElement('canvas')
    out.width = Math.max(1, Math.round(sw * scale))
    out.height = Math.max(1, Math.round(sh * scale))
    out.getContext('2d')?.drawImage(el, sx, sy, sw, sh, 0, 0, out.width, out.height)
    onConfirm(out.toDataURL('image/png'))
  }

  return (
    <Dialog fullScreen open onClose={onCancel}>
      <Stack sx={{ height: '100%', bgcolor: 'background.default' }}>
        <Box sx={{ px: 2, py: 1.5 }}>
          <Typography variant="h6">{title}</Typography>
          {subtitle ? <Typography variant="body2" color="text.secondary">{subtitle}</Typography> : null}
        </Box>
        <Box sx={{ flex: 1, minHeight: 0, mx: 2, position: 'relative', bgcolor: '#fff', border: `1px solid ${theme.palette.divider}`, borderRadius: 1 }}>
          <canvas
            ref={setCanvas}
            style={{ touchAction: 'none', width: '100%', height: '100%', display: 'block' }}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
          />
        </Box>
        <Stack direction="row" spacing={1} sx={{ p: 2, justifyContent: 'space-between' }}>
          <Button onClick={onCancel}>Annulla</Button>
          <Stack direction="row" spacing={1}>
            <Button variant="outlined" onClick={clear}>Cancella</Button>
            <Button variant="contained" disabled={!ready} onClick={confirm}>Conferma</Button>
          </Stack>
        </Stack>
      </Stack>
    </Dialog>
  )
}
