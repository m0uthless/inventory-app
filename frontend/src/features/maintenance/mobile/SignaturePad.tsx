import { useCallback, useRef, useState } from 'react'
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
  const drawing = useRef(false)
  const last = useRef<{ x: number; y: number } | null>(null)
  const points = useRef(0)
  const [ready, setReady] = useState(false)

  // Il canvas vive nel portale del Dialog: dimensioniamo con una ref a callback, non con un effect.
  const setCanvas = useCallback((el: HTMLCanvasElement | null) => {
    canvasRef.current = el
    if (!el) return
    const dpr = window.devicePixelRatio || 1
    const rect = el.getBoundingClientRect()
    el.width = Math.max(1, Math.round(rect.width * dpr))
    el.height = Math.max(1, Math.round(rect.height * dpr))
    const ctx = el.getContext('2d')
    ctx?.scale(dpr, dpr)
  }, [])

  const pos = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  const style = (ctx: CanvasRenderingContext2D) => {
    ctx.lineWidth = LINE_WIDTH
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#000'
    ctx.fillStyle = '#000'
  }

  const onDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const ctx = e.currentTarget.getContext('2d')
    if (!ctx) return
    e.currentTarget.setPointerCapture?.(e.pointerId)
    drawing.current = true
    const p = pos(e)
    last.current = p
    points.current += 1
    style(ctx)
    ctx.beginPath()
    ctx.arc(p.x, p.y, LINE_WIDTH / 2, 0, Math.PI * 2)
    ctx.fill()
  }

  const onMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || !last.current) return
    const ctx = e.currentTarget.getContext('2d')
    if (!ctx) return
    const p = pos(e)
    style(ctx)
    ctx.beginPath()
    ctx.moveTo(last.current.x, last.current.y)
    ctx.lineTo(p.x, p.y)
    ctx.stroke()
    last.current = p
    points.current += 1
  }

  const onUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return
    drawing.current = false
    last.current = null
    e.currentTarget.releasePointerCapture?.(e.pointerId)
    if (points.current >= MIN_STROKE_POINTS) setReady(true)
  }

  const clear = () => {
    const el = canvasRef.current
    el?.getContext('2d')?.clearRect(0, 0, el.width, el.height)
    points.current = 0
    setReady(false)
  }

  const confirm = () => {
    const el = canvasRef.current
    if (!el) return
    let out = el
    if (el.width > MAX_EXPORT_WIDTH) {
      const small = document.createElement('canvas')
      small.width = MAX_EXPORT_WIDTH
      small.height = Math.max(1, Math.round((el.height * MAX_EXPORT_WIDTH) / el.width))
      small.getContext('2d')?.drawImage(el, 0, 0, small.width, small.height)
      out = small
    }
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
