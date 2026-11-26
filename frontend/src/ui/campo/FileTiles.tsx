import * as React from 'react'
import { Box, IconButton, Tooltip, Typography } from '@mui/material'
import { CampoIcon } from './CampoIcon'
import { pdfThumb, type PdfThumb } from './pdfThumb'

/*
 * Allegati e documenti in miniatura (design-previews/card-tipi.html › Allegati, variante B scelta da Fede):
 * le immagini si vedono, i PDF mostrano la prima pagina, gli altri file l'icona con l'estensione.
 * La tessera intera apre il file; «Togli» compare al passaggio (sempre visibile sugli schermi touch).
 */

export type FileTileItem = {
  key: React.Key
  name: string
  /** Indirizzo del file (aprire e disegnare la miniatura). Senza, la tessera non si apre. */
  url?: string | null
  mime?: string | null
  /** Riga sotto il nome («412 KB · Federico Mutuale»); per i PDF si aggiungono le pagine. */
  meta?: React.ReactNode
  onDelete?: () => void
  /** Altre azioni nell'angolo (es. «Sostituisci»). */
  extra?: React.ReactNode
}

const extOf = (name: string) => (name.includes('.') ? name.split('.').pop()!.toUpperCase().slice(0, 4) : '')
const isImage = (f: FileTileItem) => Boolean(f.mime?.startsWith('image/')) || /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(f.name)
const isPdf = (f: FileTileItem) => f.mime === 'application/pdf' || /\.pdf$/i.test(f.name)

/** Prima pagina del PDF quando la tessera entra nello schermo. */
function usePdfThumb(url: string | null | undefined, on: boolean) {
  const ref = React.useRef<HTMLElement | null>(null)
  const [thumb, setThumb] = React.useState<PdfThumb | null>(null)
  React.useEffect(() => {
    const el = ref.current
    if (!on || !url || !el || typeof IntersectionObserver === 'undefined') return
    let alive = true
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return
      io.disconnect()
      void pdfThumb(url).then((t) => { if (alive) setThumb(t) })
    }, { rootMargin: '200px' })
    io.observe(el)
    return () => { alive = false; io.disconnect() }
  }, [url, on])
  return { ref, thumb }
}

function Tile({ f }: { f: FileTileItem }) {
  const img = isImage(f)
  const pdf = isPdf(f)
  const { ref, thumb } = usePdfThumb(f.url, pdf)
  const ext = extOf(f.name)
  const src = img ? f.url : thumb?.src
  const picSx = {
    display: 'block', position: 'relative', height: 104, borderRadius: '5px', overflow: 'hidden', bgcolor: 'archie.surface2', color: 'inherit',
    '&:focus-visible': { outline: 'none', boxShadow: (t: import('@mui/material').Theme) => t.palette.archie.focusRing },
  } as const
  const pic = (
    <>
      {src ? (
        <Box component="img" src={src} alt="" loading="lazy" sx={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: pdf ? 'top' : 'center', display: 'block', ...(pdf ? { bgcolor: '#fff' } : {}) }} />
      ) : (
        <Box sx={{ height: '100%', display: 'grid', placeItems: 'center', color: 'text.disabled' }}><CampoIcon name={img ? 'eye' : 'file'} size={30} /></Box>
      )}
      {ext ? <Box component="span" aria-hidden sx={{ position: 'absolute', right: 6, bottom: 6, px: '5px', py: '1px', borderRadius: '4px', bgcolor: 'rgb(0 0 0 / .55)', color: '#fff', fontFamily: '"Geist Mono", ui-monospace, monospace', fontSize: 11, fontWeight: 600 }}>{ext}</Box> : null}
    </>
  )
  const pages = thumb?.pages ? `${thumb.pages} ${thumb.pages === 1 ? 'pagina' : 'pagine'}` : null
  return (
    <Box component="li" ref={ref} sx={{ position: 'relative', width: 176, p: '6px 6px 8px', border: '1px solid', borderColor: 'divider', borderRadius: '8px', bgcolor: 'background.paper', '&:hover .ft-act, &:focus-within .ft-act': { opacity: 1 } }}>
      {f.url ? <Box component="a" href={f.url} target="_blank" rel="noopener" aria-label={`Apri ${f.name}`} sx={picSx}>{pic}</Box> : <Box sx={picSx}>{pic}</Box>}
      <Box sx={{ px: 0.5, pt: 0.75, minWidth: 0 }}>
        <Typography noWrap title={f.name} sx={{ fontSize: 12.5, fontWeight: 600 }}>{f.name}</Typography>
        {f.meta || pages ? <Typography noWrap component="div" sx={{ fontSize: 11.5, color: 'text.secondary' }}>{[f.meta, pages].filter(Boolean).map((x, i) => <React.Fragment key={i}>{i ? ' · ' : null}{x}</React.Fragment>)}</Typography> : null}
      </Box>
      {f.onDelete || f.extra ? (
        <Box className="ft-act" sx={{ position: 'absolute', top: 10, right: 10, display: 'inline-flex', gap: 0.5, opacity: 0, transition: 'opacity .15s', '@media (hover: none)': { opacity: 1 }, '& .MuiIconButton-root': { bgcolor: 'background.paper', boxShadow: (t) => t.palette.archie.shadowFloat, '&:hover': { bgcolor: 'background.paper' } } }}>
          {f.extra}
          {f.onDelete ? (
            <Tooltip title="Togli">
              <IconButton size="small" aria-label={`Togli ${f.name}`} onClick={f.onDelete}><CampoIcon name="trash" size={15} /></IconButton>
            </Tooltip>
          ) : null}
        </Box>
      ) : null}
    </Box>
  )
}

export function FileTiles({ items, ariaLabel = 'Allegati' }: { items: FileTileItem[]; ariaLabel?: string }) {
  return (
    <Box component="ul" aria-label={ariaLabel} sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexWrap: 'wrap', gap: 1 }}>
      {items.map((f) => <Tile key={f.key} f={f} />)}
    </Box>
  )
}
