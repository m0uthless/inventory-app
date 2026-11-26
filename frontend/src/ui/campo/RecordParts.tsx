import * as React from 'react'
import { Box, Button, ButtonBase, IconButton, InputBase, Menu, MenuItem, Popover, TextField, Tooltip, Typography } from '@mui/material'
import { copyToClipboard } from '@shared/utils/clipboard'
import { CampoIcon } from './CampoIcon'

/*
 * Pezzi comuni delle finestre dei record anagrafici (Cliente, Sito, Contatto — DESIGN.md › Record window):
 * campi della colonna laterale con il bordo arancio quando cambiano, conteggi nella testata,
 * note, e l'apertura che aspetta i dati collegati.
 */

import { recordMono } from './recordShared'

const labelSx = { fontSize: 11.5, fontWeight: 550, color: 'text.secondary' } as const

export function RecordInput({ label, value, onChange, dirty, disabled, missing, mono, placeholder, max, ariaLabel, type }: {
  label: React.ReactNode
  value: string
  onChange: (v: string) => void
  dirty?: boolean
  disabled?: boolean
  /** Campo atteso ma vuoto: «manca» accanto all'etichetta. */
  missing?: boolean
  mono?: boolean
  placeholder?: string
  max?: number
  ariaLabel?: string
  type?: 'text' | 'date'
}) {
  const miss = missing && !value.trim()
  return (
    <Box sx={{ display: 'grid', gap: 0.5, minWidth: 0 }}>
      <Typography component="label" sx={labelSx}>
        {label}{miss ? <Box component="span" sx={{ ml: 0.75, color: 'warning.main', fontWeight: 600 }}>manca</Box> : null}
      </Typography>
      <InputBase type={type} value={value} disabled={disabled} placeholder={placeholder} onChange={(e) => onChange(e.target.value)}
        inputProps={{ 'aria-label': ariaLabel ?? (typeof label === 'string' ? label : undefined), maxLength: max }}
        sx={(t) => ({
          height: 34, px: 1.25, fontSize: 13, borderRadius: '6px', border: '1px solid', bgcolor: 'background.paper',
          borderColor: dirty ? 'warning.main' : miss ? 'warning.light' : 'divider', ...(mono ? { '& input': { ...recordMono, fontSize: 12.5 } } : {}),
          '&.Mui-focused': { borderColor: 'primary.main', boxShadow: t.palette.archie.focusRing },
        })} />
    </Box>
  )
}

export function RecordSelect({ label, value, onChange, options, dirty, disabled }: {
  label: string
  value: string
  onChange: (v: string) => void
  options: { value: string; label: string; mark?: React.ReactNode }[]
  dirty?: boolean
  disabled?: boolean
}) {
  return (
    <Box sx={{ display: 'grid', gap: 0.5, minWidth: 0 }}>
      <Typography component="label" sx={labelSx}>{label}</Typography>
      <TextField select size="small" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}
        slotProps={{ htmlInput: { 'aria-label': label }, select: { displayEmpty: true } }}
        sx={{ '& .MuiOutlinedInput-root': { height: 34, fontSize: 13 }, '& fieldset': { borderColor: dirty ? 'warning.main' : undefined } }}>
        {options.map((o) => (
          <MenuItem key={o.value} value={o.value}><Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}>{o.mark}{o.label}</Box></MenuItem>
        ))}
      </TextField>
    </Box>
  )
}

export function RecordNotes({ value, onChange, dirty, disabled, placeholder, ariaLabel = 'Note' }: { value: string; onChange: (v: string) => void; dirty?: boolean; disabled?: boolean; placeholder?: string; ariaLabel?: string }) {
  return (
    <InputBase multiline minRows={3} value={value} disabled={disabled} placeholder={placeholder} onChange={(e) => onChange(e.target.value)}
      inputProps={{ 'aria-label': ariaLabel }}
      sx={(t) => ({ width: '100%', p: '8px 10px', fontSize: 13, lineHeight: 1.5, borderRadius: '6px', border: '1px solid', borderColor: dirty ? 'warning.main' : 'divider', '&.Mui-focused': { borderColor: 'primary.main', boxShadow: t.palette.archie.focusRing } })} />
  )
}

/** Conteggio sulla testata («5 siti») che porta alla sezione; `warn` lo colora d'arancio con il motivo nel tooltip. */
export function BandStat({ n, one, many, warn, onClick }: { n: number | null; one: string; many: string; warn?: string; onClick: () => void }) {
  return (
    <ButtonBase onClick={onClick} title={warn} sx={{
      height: 20, px: 0.9, borderRadius: '5px', fontSize: 11.5, fontWeight: 550, whiteSpace: 'nowrap',
      bgcolor: warn ? 'rgb(224 164 58 / .28)' : 'rgb(255 255 255 / .12)', color: warn ? '#fde9c4' : '#e6f2ee',
      '&:hover': { bgcolor: warn ? 'rgb(224 164 58 / .4)' : 'rgb(255 255 255 / .22)', color: '#fff' }, '& b': { fontWeight: 700, color: '#fff', mr: 0.5 },
      '&.Mui-focusVisible': { boxShadow: '0 0 0 2px rgb(255 255 255 / .6)' },
    }}><b>{n ?? '…'}</b>{n === 1 ? one : many}</ButtonBase>
  )
}

/** Etichetta sulla testata accanto al titolo (vendor, stato, «Nel cestino»). */
export function BandChip({ children }: { children: React.ReactNode }) {
  return <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, fontSize: 11.5, fontWeight: 600, px: 1, py: '2px', borderRadius: '5px', bgcolor: 'rgb(255 255 255 / .16)' }}>{children}</Box>
}

/** Sezione in arrivo: spazio fermo e vuoto, niente spinner. */
export function RecordLoader() {
  return <Box aria-busy="true" sx={{ minHeight: 48 }} />
}

/** «Copia» di un valore: compare al passaggio sulla riga (sempre visibile sugli schermi touch), poi conferma con la spunta. */
function CopyValue({ text, label }: { text: string; label: string }) {
  const [done, setDone] = React.useState(false)
  React.useEffect(() => { if (!done) return; const t = window.setTimeout(() => setDone(false), 1400); return () => window.clearTimeout(t) }, [done])
  return (
    <Tooltip title={done ? 'Copiato' : 'Copia'}>
      <IconButton className="rec-copy" size="small" aria-label={`Copia ${label.toLowerCase()}`} onClick={() => { void copyToClipboard(text).then(() => setDone(true)) }}
        sx={{ width: 24, height: 24, alignSelf: 'center', color: done ? 'primary.main' : 'text.disabled', opacity: done ? 1 : 0, transition: 'opacity .12s', '&:hover': { color: 'primary.main' }, '&.Mui-focusVisible': { opacity: 1 }, '@media (hover: none)': { opacity: 1 } }}>
        <CampoIcon name={done ? 'check' : 'copy'} size={14} />
      </IconButton>
    </Tooltip>
  )
}

/**
 * Un dato letto come testo (finestre in lettura, variante «Righe» di design-previews/card-tipi.html):
 * etichetta a sinistra, valore, e «copia» al passaggio per i valori a spaziatura fissa (codici, IP, telefoni)
 * o con `copy`. Occupa sempre tutta la riga della griglia; le righe sono separate da una linea.
 */
export function RecordValue({ label, children, mono, copy }: { label: string; children?: React.ReactNode; wide?: boolean; mono?: boolean; copy?: string }) {
  const empty = children == null || children === '' || children === false
  const text = empty ? undefined : copy ?? (mono && (typeof children === 'string' || typeof children === 'number') ? String(children) : undefined)
  return (
    <Box className="rec-value" sx={{
      gridColumn: '1 / -1', display: 'grid', gridTemplateColumns: { xs: '96px minmax(0,1fr) 24px', sm: '112px minmax(0,1fr) 24px' }, columnGap: 1.25, alignItems: 'baseline', minWidth: 0, py: '7px',
      '.rec-value + &': { borderTop: '1px solid', borderColor: 'divider' }, '&:first-child': { pt: 0 }, '&:last-child': { pb: 0 },
      '&:hover .rec-copy': { opacity: 1 },
    }}>
      <Typography component="span" sx={{ fontSize: 12, color: 'text.secondary', overflowWrap: 'anywhere' }}>{label}</Typography>
      <Box component="span" sx={{ fontSize: mono ? 12.5 : 13, minHeight: 19, minWidth: 0, overflowWrap: 'anywhere', ...(mono ? recordMono : {}), color: empty ? 'text.disabled' : 'text.primary' }}>{empty ? '—' : children}</Box>
      {text ? <CopyValue text={text} label={label} /> : <span />}
    </Box>
  )
}

/** Collegamento dentro un valore (cliente, sito): verde con la freccia, va a capo con il testo. */
export function RecordLink({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) {
  if (!onClick) return <>{children}</>
  return (
    <ButtonBase onClick={onClick} sx={{ display: 'inline', justifySelf: 'start', font: 'inherit', fontSize: 13, fontWeight: 550, color: 'primary.main', textAlign: 'left', '&:hover': { textDecoration: 'underline', textUnderlineOffset: '3px' }, '&.Mui-focusVisible': { boxShadow: (t) => t.palette.archie.focusRing, borderRadius: '3px' } }}>
      {children}<Box component="span" aria-hidden sx={{ ml: 0.5 }}>→</Box>
    </ButtonBase>
  )
}

/**
 * Un dato che si legge come testo e diventa un campo in modifica («Modifica» nel ⋯):
 * lo stesso schema per inventario, cliente, sito e contatto.
 */
export function RecordField({ editing, label, value, onChange, dirty, wide, mono, placeholder, missing, max, show, type }: {
  editing: boolean
  label: string
  value: string
  onChange: (v: string) => void
  dirty?: boolean
  wide?: boolean
  mono?: boolean
  placeholder?: string
  /** Dato atteso: «manca» in modifica, in arancio in lettura. */
  missing?: boolean
  max?: number
  /** Come mostrarlo in lettura (date, link…). */
  show?: (v: string) => React.ReactNode
  type?: 'text' | 'date'
}) {
  if (editing) {
    return (
      <Box sx={{ gridColumn: wide ? '1 / -1' : undefined, minWidth: 0 }}>
        <RecordInput type={type} label={label} value={value} onChange={onChange} dirty={dirty} mono={mono} placeholder={placeholder} missing={missing} max={max} />
      </Box>
    )
  }
  const v = value.trim()
  return (
    <RecordValue label={label} wide={wide} mono={mono && Boolean(v)}>
      {v ? (show ? show(v) : v) : missing ? <Box component="span" sx={{ color: 'warning.main', fontWeight: 550, fontFamily: 'inherit' }}>manca</Box> : null}
    </RecordValue>
  )
}

/** Griglia dei dati della colonna laterale: due colonne per i campi in modifica, righe in lettura. */
export function RecordGrid({ children }: { children: React.ReactNode }) {
  // In lettura i valori sono righe a tutta larghezza separate da una linea: niente spazio fra una riga e l'altra.
  return <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: '12px 16px', '&:not(:has(input, textarea, [role="combobox"]))': { rowGap: 0 } }}>{children}</Box>
}

/** Etichetta «In modifica» sulla testata. */
export function BandEditing() {
  return <Box component="span" sx={{ fontSize: 11.5, fontWeight: 650, px: 1, py: '2px', borderRadius: '5px', bgcolor: '#e0a43a', color: '#2b1d00' }}>In modifica</Box>
}

/** Titolo modificabile nella testata (in «Modifica»): tratteggiato, pieno quando è cambiato. */
export function BandTitleInput({ value, onChange, dirty, label = 'Titolo' }: { value: string; onChange: (v: string) => void; dirty?: boolean; label?: string }) {
  return (
    <InputBase value={value} onChange={(e) => onChange(e.target.value)} inputProps={{ 'aria-label': label }}
      sx={{ flex: 1, minWidth: 200, height: 32, px: 1.25, fontSize: 17, fontWeight: 650, color: '#fff', bgcolor: 'rgb(255 255 255 / .1)', borderRadius: '6px',
        border: '1px solid', borderStyle: dirty ? 'solid' : 'dashed', borderColor: dirty ? '#fff' : 'rgb(255 255 255 / .45)', '&.Mui-focused': { borderStyle: 'solid', borderColor: '#fff' } }} />
  )
}

/** Piccola azione accanto alle proprietà della testata (es. «Assegna a me»). */
export function BandAction({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <ButtonBase onClick={onClick} sx={{ height: 26, px: 1.1, borderRadius: '6px', fontSize: 12, fontWeight: 600, color: '#fff', bgcolor: 'rgb(255 255 255 / .1)', '&:hover': { bgcolor: 'rgb(255 255 255 / .2)' }, '&.Mui-focusVisible': { boxShadow: '0 0 0 2px rgb(255 255 255 / .6)' } }}>{children}</ButtonBase>
  )
}

/** Riquadro di una proprietà-data della testata (`BandProp panel`): campo data e «Togli». */
export function BandDatePanel({ value, onChange, close, label = 'Scadenza', clearable = true }: { value: string; onChange: (v: string) => void; close: () => void; label?: string; clearable?: boolean }) {
  return (
    <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
      <InputBase type="date" autoFocus value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') close() }} inputProps={{ 'aria-label': label }}
        sx={{ height: 32, px: 1, fontSize: 13, border: '1px solid', borderColor: 'archie.borderStrong', borderRadius: '6px' }} />
      {clearable && value ? <Button size="small" onClick={() => { onChange(''); close() }}>Togli</Button> : null}
    </Box>
  )
}

/**
 * Proprietà nella testata (finestra della issue): si legge come etichetta e, se si può cambiare, apre un menu
 * (`options`) o un piccolo riquadro (`panel`: data, testo). In modifica ha il bordo tratteggiato, cambiata il bordo pieno.
 */
export function BandProp({ label, children, options, onPick, panel, onClick, editable, dirty, tone, disabled }: {
  /** Nome della proprietà: il pulsante si chiama «<label>: cambia». */
  label: string
  children: React.ReactNode
  options?: { value: string; label: React.ReactNode; selected?: boolean }[]
  onPick?: (v: string) => void
  panel?: (close: () => void) => React.ReactNode
  /** Azione semplice al clic (es. aprire il caso ServiceNow). */
  onClick?: () => void
  editable?: boolean
  dirty?: boolean
  tone?: 'error' | 'warning'
  disabled?: boolean
}) {
  const [el, setEl] = React.useState<HTMLElement | null>(null)
  const active = !disabled && Boolean(options || panel || onClick)
  const sx = {
    display: 'inline-flex', alignItems: 'center', gap: 0.6, height: 26, px: 1.1, borderRadius: '6px', fontSize: 12, fontWeight: 500, whiteSpace: 'nowrap',
    border: '1px solid', borderStyle: editable && !dirty ? 'dashed' : 'solid',
    borderColor: dirty ? '#fff' : editable ? 'rgb(255 255 255 / .45)' : 'transparent',
    bgcolor: dirty ? 'rgb(255 255 255 / .2)' : tone === 'error' ? 'rgb(214 64 52 / .8)' : tone === 'warning' ? 'rgb(224 164 58 / .3)' : 'rgb(255 255 255 / .1)',
    color: tone === 'error' ? '#ffe7e3' : tone === 'warning' ? '#fde9c4' : '#d7e9e3',
    '& b': { color: '#fff', fontWeight: 600 },
  } as const
  if (!active) return <Box component="span" sx={sx}>{children}</Box>
  const close = () => setEl(null)
  return (
    <>
      <ButtonBase aria-haspopup={onClick ? undefined : options ? 'menu' : 'dialog'} aria-label={onClick ? undefined : `${label}: cambia`}
        onClick={(e) => (onClick ? onClick() : setEl(e.currentTarget))}
        sx={{ ...sx, '&:hover': { bgcolor: tone === 'error' ? 'rgb(214 64 52 / .92)' : 'rgb(255 255 255 / .18)' }, '&:hover .bp-car': { opacity: 0.85 }, '&.Mui-focusVisible': { boxShadow: '0 0 0 2px rgb(255 255 255 / .6)' } }}>
        {children}
        {onClick ? null : <Box component="span" className="bp-car" sx={{ display: 'inline-flex', mr: -0.4, opacity: editable || el ? 0.85 : 0, transition: 'opacity .15s' }}><CampoIcon name="chevD" size={12} /></Box>}
        {dirty ? <Box component="span" aria-label="cambiata" sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: '#ffd27a' }} /> : null}
      </ButtonBase>
      {options ? (
        <Menu anchorEl={el} open={Boolean(el)} onClose={close}>
          {options.map((o) => (
            <MenuItem key={o.value} selected={o.selected} onClick={() => { close(); onPick?.(o.value) }} sx={{ fontSize: 13, gap: 1 }}>{o.label}</MenuItem>
          ))}
        </Menu>
      ) : panel ? (
        <Popover open={Boolean(el)} anchorEl={el} onClose={close} anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }} slotProps={{ paper: { sx: { mt: 0.75, p: 1.25, minWidth: 240 } } }}>
          <Typography sx={{ ...labelSx, mb: 0.75 }}>{label}</Typography>
          {panel(close)}
        </Popover>
      ) : null}
    </>
  )
}

/** Valore che si cambia sul posto da un piccolo menu (stato, priorità, assegnatario), senza passare da «Modifica». */
export function QuickPick({ label, value, options, onPick, disabled, after, wide }: {
  label: string
  value: React.ReactNode
  options: { value: string; label: React.ReactNode; selected?: boolean }[]
  onPick: (v: string) => void
  disabled?: boolean
  after?: React.ReactNode
  wide?: boolean
}) {
  const [el, setEl] = React.useState<HTMLElement | null>(null)
  return (
    <Box sx={{ display: 'grid', gap: '3px', minWidth: 0, gridColumn: wide ? '1 / -1' : undefined }}>
      <Typography component="span" sx={{ fontSize: 11.5, fontWeight: 550, color: 'text.secondary' }}>{label}</Typography>
      <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1.25, minHeight: 22 }}>
        <ButtonBase disabled={disabled} aria-haspopup="menu" aria-label={`${label}: cambia`} onClick={(e) => setEl(e.currentTarget)} sx={{
          display: 'inline-flex', alignItems: 'center', gap: 0.75, fontSize: 13, borderRadius: '6px', pr: 0.5, py: '1px',
          '&:hover': { bgcolor: 'archie.surface2', boxShadow: (t) => `0 0 0 4px ${t.palette.archie.surface2}` }, '&.Mui-focusVisible': { boxShadow: (t) => t.palette.archie.focusRing },
        }}>
          {value}{disabled ? null : <Box component="span" sx={{ display: 'inline-flex', color: 'text.disabled' }}><CampoIcon name="chevD" size={13} /></Box>}
        </ButtonBase>
        {after}
      </Box>
      <Menu anchorEl={el} open={Boolean(el)} onClose={() => setEl(null)}>
        {options.map((o) => (
          <MenuItem key={o.value} selected={o.selected} onClick={() => { setEl(null); onPick(o.value) }} sx={{ fontSize: 13, gap: 1 }}>{o.label}</MenuItem>
        ))}
      </Menu>
    </Box>
  )
}

const PRIORITY_LEVEL: Record<string, number> = { low: 1, medium: 2, high: 3, critical: 4 }
/** Tacche della priorità sulla testata (bianche su verde): issue e task di area. */
export function PriorityBars({ priority }: { priority: string }) {
  const n = PRIORITY_LEVEL[priority] ?? 0
  return (
    <Box component="span" aria-hidden sx={{ display: 'inline-flex', gap: '2px' }}>
      {[1, 2, 3, 4].map((i) => <Box key={i} component="span" sx={{ width: 3, height: 10, borderRadius: '1px', bgcolor: i <= n ? '#fff' : 'rgb(255 255 255 / .3)' }} />)}
    </Box>
  )
}
