/*
 * Miniatura della prima pagina di un PDF (allegati in miniatura, design-previews/card-tipi.html › Allegati B).
 * pdf.js si carica solo quando serve la prima miniatura; ogni file si disegna una volta sola per sessione.
 * Se il PDF non si legge (protetto, rotto, permessi) la promessa dà `null` e resta la tessera con l'icona.
 */

export type PdfThumb = { src: string; pages: number }

const cache = new Map<string, Promise<PdfThumb | null>>()
// Poche alla volta: in una finestra con molti documenti il resto aspetta il suo turno.
let running = 0
const queue: (() => void)[] = []
const slot = () => new Promise<void>((go) => { if (running < 2) { running++; go() } else queue.push(() => { running++; go() }) })
const release = () => { running--; queue.shift()?.() }

async function draw(url: string, width: number): Promise<PdfThumb | null> {
  await slot()
  try {
    const pdfjs = await import('pdfjs-dist')
    // Il worker passa da Vite (`?worker`): esce come .js, che ogni server manda col tipo giusto (il .mjs no).
    if (!pdfjs.GlobalWorkerOptions.workerPort) {
      const { default: PdfWorker } = await import('pdfjs-dist/build/pdf.worker.min.mjs?worker')
      pdfjs.GlobalWorkerOptions.workerPort = new PdfWorker()
    }
    const task = pdfjs.getDocument({ url, disableAutoFetch: true })
    try {
      const doc = await task.promise
      const page = await doc.getPage(1)
      const base = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: width / base.width })
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      await page.render({ canvas, viewport }).promise
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.82))
      return blob ? { src: URL.createObjectURL(blob), pages: doc.numPages } : null
    } finally {
      void task.destroy()
    }
  } catch {
    return null
  } finally {
    release()
  }
}

/** Disegna (o riprende dalla cache) la prima pagina del PDF a `width` px di larghezza. */
export function pdfThumb(url: string, width = 352): Promise<PdfThumb | null> {
  let p = cache.get(url)
  if (!p) { p = draw(url, width); cache.set(url, p) }
  return p
}
