import * as React from 'react'
import { Box, Button, Collapse, Dialog, IconButton, Tooltip, Typography, alpha, useMediaQuery, type Theme } from '@mui/material'
import { CampoIcon, type CampoIconName } from './CampoIcon'
import { CampoDialog } from './CampoDialog'
import { RecordFrameContext, recordBackdropSx, recordPaperSx } from './recordFrame'

/**
 * Finestra di un record (DESIGN.md › Record window, anteprima design-previews/ud-base.html,
 * variante D): sostituisce la scheda flottante su desktop. Larga e centrata sopra l'elenco
 * attenuato, testata Band con identità e azioni, corpo libero (di solito colonna principale +
 * colonna laterale), una sola barra «N modifiche da salvare». Esc, la × o un clic fuori la
 * chiudono; con modifiche in sospeso chiede prima conferma. A tutto schermo sul telefono.
 */
export type RecordModalProps = {
  open: boolean
  onClose: () => void
  /** Nome accessibile della finestra. */
  ariaLabel: string
  avatar?: React.ReactNode
  title: React.ReactNode
  subtitle?: React.ReactNode
  /** Testata snella (senza avatar o riquadro): meno alta, titolo 19px. */
  compact?: boolean
  /** Etichette sotto il sottotitolo (ruoli, stato…), già nello stile per la Band. */
  tags?: React.ReactNode
  /** Badge accanto al titolo (es. «Disattivato»). */
  status?: React.ReactNode
  /** Testo grande in filigrana nella testata (es. «#1041»). */
  watermark?: string
  /** "3 di 12" con precedente/successivo. */
  position?: string
  onPrev?: () => void
  onNext?: () => void
  /** Azioni nella testata (pulsanti con `bandButtonSx`). */
  actions?: React.ReactNode
  /** Numero di modifiche in sospeso: > 0 mostra la barra di salvataggio. */
  dirtyCount?: number
  /** Nota accanto al conteggio nella barra (es. «riguarda 6 persone»). */
  dirtyNote?: string
  saving?: boolean
  /** Modalità modifica (es. inventario, «Modifica» dal ⋯): la barra resta visibile anche senza cambiamenti; Annulla esce. */
  editing?: boolean
  onSave?: () => void
  onDiscard?: () => void
  children: React.ReactNode
}

/** Etichetta nella testata Band. */
export function BandTag({ children }: { children: React.ReactNode }) {
  // Stesso aspetto di una proprietà della testata in sola lettura (`BandProp` senza scelte).
  return <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.6, height: 26, px: 1.1, borderRadius: '6px', fontSize: 12, fontWeight: 500, bgcolor: 'rgb(255 255 255 / .1)', color: '#d7e9e3', whiteSpace: 'nowrap', border: '1px solid transparent', '& b': { color: '#fff', fontWeight: 600 } }}>{children}</Box>
}

/** Riquadro di una sezione del corpo (colonna principale o laterale). */
export function RecordSection({ title, hint, end, children, sx, icon, headed, tone, collapsible, defaultOpen = true, peek, toggleLabel }: {
  title?: React.ReactNode; hint?: React.ReactNode; end?: React.ReactNode; children: React.ReactNode; sx?: object
  /** Icona colorata accanto al titolo. */
  icon?: CampoIconName
  /** Titolo su una fascia tenue con la linea sotto: di serie quando c'è un titolo (`headed={false}` per toglierla). */
  headed?: boolean
  /** Tinta di tutta la sezione: `error` per una scadenza superata, `safe` (verde Campo sterile) per credenziali e permessi. */
  tone?: 'error' | 'safe'
  /** Una parte del contenuto si chiude e si riapre dalla freccia nel titolo. */
  collapsible?: boolean; defaultOpen?: boolean
  /** Con `collapsible`: contenuto sempre visibile sopra la parte che si apre. */
  peek?: React.ReactNode
  /** Nome della parte che si apre, per la freccia («le tappe»). */
  toggleLabel?: string
}) {
  const [open, setOpen] = React.useState(defaultOpen)
  const contentId = React.useId()
  const err = tone === 'error'
  const safe = tone === 'safe'
  headed = headed ?? Boolean(title)
  const toggle = collapsible ? (
    <Tooltip title={open ? `Nascondi ${toggleLabel ?? 'i dettagli'}` : `Mostra ${toggleLabel ?? 'i dettagli'}`}>
      <IconButton size="small" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls={contentId}
        aria-label={open ? `Nascondi ${toggleLabel ?? 'i dettagli'}` : `Mostra ${toggleLabel ?? 'i dettagli'}`}
        sx={{ width: 26, height: 26, ml: end ? 0 : 'auto', color: 'text.secondary', '& svg': { transition: 'transform .2s', transform: open ? 'rotate(180deg)' : 'none' } }}>
        <CampoIcon name="chevD" size={16} />
      </IconButton>
    </Tooltip>
  ) : null
  const body = <>{peek}{collapsible ? <Collapse in={open} id={contentId}>{children}</Collapse> : children}</>
  return (
    <Box component="section" sx={(t) => ({
      bgcolor: err ? 'error.light' : safe ? alpha(t.palette.archie.field, 0.55) : 'background.paper', border: '1px solid',
      borderColor: err ? alpha(t.palette.error.main, 0.3) : safe ? alpha(t.palette.primary.main, 0.22) : 'divider',
      borderRadius: '10px', p: headed ? 0 : '16px 18px 18px', minWidth: 0, overflow: headed ? 'hidden' : undefined, ...sx,
    })}>
      {title || end ? (
        <Box sx={(t) => ({
          display: 'flex', alignItems: headed || icon || collapsible ? 'center' : 'baseline', gap: 1, flexWrap: headed ? 'nowrap' : 'wrap',
          ...(headed ? { minHeight: 44, px: '18px', py: 0.75, borderBottom: '1px solid', borderColor: err ? alpha(t.palette.error.main, 0.22) : safe ? alpha(t.palette.primary.main, 0.18) : 'divider', bgcolor: err ? alpha(t.palette.error.main, 0.07) : safe ? 'archie.field' : 'archie.surface2' } : { mb: 1.5 }),
        })}>
          {icon ? <Box component="span" aria-hidden sx={{ display: 'inline-flex', flex: 'none', color: err ? 'error.main' : 'primary.main' }}><CampoIcon name={icon} size={16} /></Box> : null}
          {title ? <Typography component="h3" sx={{ fontSize: 14, fontWeight: 650, ...(headed ? { flex: '0 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } : {}) }}>{title}</Typography> : null}
          {hint ? <Typography sx={{ fontSize: 12, color: 'text.secondary', flex: 1, minWidth: 0, lineHeight: 1.35, py: 0.25 }}>{hint}</Typography> : null}
          {end ? <Box sx={{ ml: 'auto', minWidth: 0, flex: headed ? '0 1 auto' : undefined }}>{end}</Box> : null}
          {toggle}
        </Box>
      ) : null}
      {headed ? <Box sx={{ p: '14px 18px 18px' }}>{body}</Box> : body}
    </Box>
  )
}

export function RecordModal({
  open, onClose, ariaLabel, avatar, compact, title, subtitle, tags, status, watermark, position, onPrev, onNext, actions,
  dirtyCount = 0, dirtyNote, saving, editing, onSave, onDiscard, children,
}: RecordModalProps) {
  const phone = useMediaQuery((t: Theme) => t.breakpoints.down('md'))
  const [confirm, setConfirm] = React.useState<null | (() => void)>(null)
  // Uscire (chiudere o passare a un altro record) con modifiche in sospeso chiede conferma.
  const guard = (go: () => void) => () => { if (dirtyCount > 0 && !saving) setConfirm(() => go); else go() }
  const close = guard(onClose)
  const ownId = React.useId()
  // Dentro una pila di record il Dialog è del contenitore: qui solo testata, corpo e barra.
  const host = React.useContext(RecordFrameContext)
  const active = !host || host.active
  const titleId = host ? host.titleId : ownId
  React.useEffect(() => { if (host?.active) host.setClose(close) })
  React.useEffect(() => { if (host?.active && open) host.reportOpen() }, [host, open])

  const frame = (
    <>
      {/* Testata Band */}
      <Box component="header" sx={{ position: 'relative', borderRadius: '12px', p: compact ? { xs: '14px 14px 16px', md: '14px 20px 15px' } : { xs: '16px 16px 18px', md: '18px 22px 20px' }, color: '#fff', background: (t) => `linear-gradient(160deg, ${t.palette.archie.band2}, ${t.palette.archie.band})`, ...(watermark ? { overflow: 'hidden', isolation: 'isolate' } : {}) }}>
        {watermark ? (
          <Box component="span" aria-hidden sx={{ position: 'absolute', zIndex: -1, right: 20, bottom: { xs: -24, md: -34 }, fontFamily: '"Geist Mono", ui-monospace, monospace', fontWeight: 600, fontSize: watermark.length > 9 ? { xs: 64, md: 84 } : watermark.length > 6 ? { xs: 76, md: 100 } : { xs: 92, md: 124 }, lineHeight: 1, letterSpacing: '-0.04em', color: 'rgb(255 255 255 / .065)', pointerEvents: 'none', userSelect: 'none', whiteSpace: 'nowrap' }}>{watermark}</Box>
        ) : null}
        {host?.crumbs.length ? (
          <Box component="nav" aria-label="Percorso" sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 0.75, mb: 1, pr: 5, fontSize: 12, color: 'rgb(255 255 255 / .6)' }}>
            {host.crumbs.map((c, i) => (
              <React.Fragment key={i}>
                {i ? <span aria-hidden>/</span> : null}
                <Box component="button" type="button" onClick={guard(c.onBack)} sx={{
                  border: 0, background: 'none', p: 0, font: 'inherit', fontWeight: 550, color: 'rgb(255 255 255 / .86)', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '2px',
                  '&:hover': { color: '#fff', textDecoration: 'underline', textUnderlineOffset: '3px' }, '&:focus-visible': { outline: '2px solid rgb(255 255 255 / .6)', borderRadius: '3px' },
                }}>{i ? null : <CampoIcon name="chevL" size={14} />}{c.label}</Box>
              </React.Fragment>
            ))}
          </Box>
        ) : null}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: { xs: 'wrap', md: 'nowrap' }, pr: 5 }}>
          {avatar}
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography component="h2" id={active ? titleId : undefined} sx={{ fontSize: compact ? 19 : 20, lineHeight: 1.25, fontWeight: 650, letterSpacing: '-0.01em', display: 'flex', alignItems: 'center', gap: 1.25, flexWrap: 'wrap' }}>
              {title}{status}
            </Typography>
            {subtitle ? <Typography sx={{ mt: 0.4, fontSize: 12.5, color: 'rgb(255 255 255 / .74)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: { md: 'nowrap' } }}>{subtitle}</Typography> : null}
            {tags ? <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mt: compact ? 1 : 1.1 }}>{tags}</Box> : null}
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flex: 'none' }}>
            {actions}
            {/* Posizione e frecce sempre per ultime: restano nello stesso punto anche quando i pulsanti
                prima cambiano da un record all'altro. In modifica restano lì, spente. */}
            {position || onPrev || onNext ? (
              <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25, ml: 0.5, pl: 1.25, borderLeft: '1px solid rgb(255 255 255 / .18)', opacity: editing ? 0.5 : 1 }}>
                {position ? <Typography sx={{ fontSize: 12, color: 'rgb(255 255 255 / .7)', mr: 0.5, minWidth: 44, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{position}</Typography> : null}
                <Tooltip title="Precedente"><span><IconButton aria-label="Precedente" disabled={!onPrev || editing} onClick={onPrev ? guard(onPrev) : undefined} sx={{ color: 'rgb(255 255 255 / .85)', '&:hover': { bgcolor: 'rgb(255 255 255 / .14)' }, '&.Mui-disabled': { color: 'rgb(255 255 255 / .3)' } }}><CampoIcon name="chevL" /></IconButton></span></Tooltip>
                <Tooltip title="Successivo"><span><IconButton aria-label="Successivo" disabled={!onNext || editing} onClick={onNext ? guard(onNext) : undefined} sx={{ color: 'rgb(255 255 255 / .85)', '&:hover': { bgcolor: 'rgb(255 255 255 / .14)' }, '&.Mui-disabled': { color: 'rgb(255 255 255 / .3)' } }}><CampoIcon name="chevR" /></IconButton></span></Tooltip>
              </Box>
            ) : null}
          </Box>
        </Box>
        <IconButton aria-label="Chiudi" onClick={close} sx={{ position: 'absolute', top: 10, right: 10, color: 'rgb(255 255 255 / .85)', '&:hover': { bgcolor: 'rgb(255 255 255 / .14)', color: '#fff' } }}>
          <CampoIcon name="x" />
        </IconButton>
      </Box>

      <Box sx={{ mt: 2 }}>{children}</Box>

      {/* Barra di salvataggio: compare solo con modifiche in sospeso */}
      {dirtyCount > 0 || editing ? (
        <Box role="status" sx={{
          position: 'sticky', bottom: { xs: 8, md: 12 }, zIndex: 2, mt: 2, display: 'flex', alignItems: 'center', gap: 1.25, p: '8px 8px 8px 14px', borderRadius: '10px',
          bgcolor: 'text.primary', color: 'background.default', boxShadow: (t) => t.palette.archie.shadowFloat,
          '@keyframes rm-in': { from: { opacity: 0, transform: 'translateY(8px)' } }, animation: 'rm-in .22s cubic-bezier(.2,.8,.2,1)',
          '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
        }}>
          <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: 'warning.main', flex: 'none' }} />
          <Typography sx={{ fontSize: 13, fontWeight: 600, flex: 1 }}>
            {dirtyCount ? `${dirtyCount} ${dirtyCount === 1 ? 'modifica da salvare' : 'modifiche da salvare'}` : 'In modifica · nessun cambiamento'}
            {dirtyNote ? <Box component="span" sx={{ fontWeight: 400, opacity: 0.72, display: { xs: 'none', sm: 'inline' } }}> · {dirtyNote}</Box> : null}
          </Typography>
          <Button size="small" onClick={onDiscard} disabled={saving} sx={{ color: 'inherit', border: '1px solid', borderColor: 'rgb(255 255 255 / .25)', '&:hover': { bgcolor: 'rgb(255 255 255 / .1)' } }}>Annulla</Button>
          <Button size="small" variant="contained" onClick={onSave} disabled={saving || dirtyCount === 0} sx={{ '&.Mui-disabled': { bgcolor: 'rgb(255 255 255 / .14)', color: 'rgb(255 255 255 / .5)' } }}>{saving ? 'Salvataggio…' : 'Salva le modifiche'}</Button>
        </Box>
      ) : null}

      <CampoDialog open={Boolean(confirm)} onClose={() => setConfirm(null)} labelId="record-leave-title" width={420}
        title="Ci sono modifiche non salvate" sub="Se esci adesso le perdi."
        footer={<><Box sx={{ flex: 1 }} /><Button onClick={() => setConfirm(null)}>Continua a modificare</Button><Button variant="contained" color="error" onClick={() => { const go = confirm; setConfirm(null); onDiscard?.(); go?.() }}>Esci senza salvare</Button></>}>
        <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>Puoi tornare indietro e usare «Salva le modifiche» nella barra in basso.</Typography>
      </CampoDialog>
    </>
  )
  if (host) return frame
  return (
    <Dialog
      open={open} onClose={close} fullScreen={phone} scroll="body" aria-label={ariaLabel} aria-labelledby={titleId} maxWidth={false}
      slotProps={{ backdrop: { sx: recordBackdropSx }, paper: { sx: recordPaperSx(phone) } }}
    >
      {frame}
    </Dialog>
  )
}
