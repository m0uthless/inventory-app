import * as React from 'react'
import { Box, Divider, IconButton, LinearProgress, ListItemIcon, ListItemText, MenuItem, Popover, Tooltip } from '@mui/material'
import {
  DataGrid,
  type DataGridProps,
  type GridColDef,
  type GridColumnHeaderParams,
  type GridColumnMenuProps,
  type GridColumnOrderChangeParams,
  type GridColumnResizeParams,
  type GridColumnVisibilityModel,
  type GridPaginationModel,
  type GridRowSelectionModel,
  type GridSortModel,
  type GridValidRowModel,
  type GridRowId,
} from '@mui/x-data-grid'
import type { ReactNode } from 'react'
import { alpha, useTheme, type SxProps, type Theme } from '@mui/material/styles'
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward'
import FilterListIcon from '@mui/icons-material/FilterList'
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward'
import ViewColumnIcon from '@mui/icons-material/ViewColumn'
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff'
import { useColumnPrefs, applyColumnOrder, applyColumnWidths, type UseColumnPrefsReturn } from '@shared/hooks/useColumnPrefs'
import { useColumnDragReorder } from '@shared/hooks/useColumnDragReorder'
import { isRecord } from '@shared/utils/guards'
import GridPaginationFooter from '@shared/ui/GridPaginationFooter'
import EmptyStatePanel from '@shared/ui/EmptyStatePanel'
import FilterAltOutlinedIcon from '@mui/icons-material/FilterAltOutlined'
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import { Typography } from '@mui/material'
import { useDrawerAppearance } from './DrawerShell'

export type GridEmptyState = {
  title: string
  subtitle?: string
  action?: ReactNode
}

type Props<R extends GridValidRowModel> = {
  rows: R[]
  columns: GridColDef<R>[]
  loading?: boolean
  rowCount: number
  paginationModel: GridPaginationModel
  onPaginationModelChange: (model: GridPaginationModel) => void
  sortModel: GridSortModel
  onSortModelChange: (model: GridSortModel) => void
  onRowClick?: (id: number) => void
  /** Apre il record: doppio clic o Invio su una riga (il clic singolo resta per selezionare). */
  onRowOpen?: (id: number) => void
  onRowContextMenu?: (row: R, event: React.MouseEvent<HTMLElement>) => void
  height?: number | string
  /** Altezza in base alle righe (aspetto "campo"): niente spazio vuoto sotto pochi risultati. */
  autoHeight?: boolean
  pageSizeOptions?: number[]
  deletedField?: keyof R | string
  /** Classe CSS extra per riga (es. per attenuare visivamente righe "chiuse"). */
  getRowClassName?: (row: R) => string | null | undefined | false
  getRowId?: DataGridProps<R>['getRowId']
  sx?: SxProps<Theme>
  slots?: DataGridProps<R>['slots']
  slotProps?: DataGridProps<R>['slotProps']
  density?: DataGridProps<R>['density']
  /** Altezza riga in px (predefinita 36). */
  rowHeight?: number
  /** Colonne nascoste finché l'utente non le mostra dal pannello Colonne. */
  defaultHiddenColumns?: string[]
  zebra?: boolean
  checkboxSelection?: boolean
  rowSelectionModel?: GridRowSelectionModel
  onRowSelectionModelChange?: (model: GridRowSelectionModel) => void
  columnVisibilityModel?: GridColumnVisibilityModel
  emptyState?: GridEmptyState
  pageKey?: string
  username?: string
  footerLabel?: string
  /**
   * Ref che riceve l'istanza di useColumnPrefs, usato da EntityListCard
   * per gestire il pannello colonne nella toolbar esterna.
   */
  colPrefsRef?: React.MutableRefObject<UseColumnPrefsReturn | null>
  /** Callback per aprire il ColumnCustomizerPanel dall'header colonna. */
  onOpenColumnPanel?: (anchorEl: HTMLElement) => void
  /** Mappa field → configurazione filtro URL per il kebab menu. */
  filterConfig?: Record<string, ColumnFilterConfig>
  /** Riga di ricerca per colonna sotto le intestazioni (aspetto "campo"). */
  columnSearch?: { open: boolean; fields: Record<string, ColumnSearchField> }

}

export type ColumnSearchField = {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  /** Se presente, al posto del campo di testo compare un elenco a scelta. */
  options?: { value: string; label: string }[]
  /** Etichetta della scelta vuota (predefinita "Tutti"). */
  allLabel?: string
  /**
   * Campo di data: Oggi, Ieri, Ultimi 3 giorni e Intervallo (dal… al…). Il valore è
   * 'today' | 'yesterday' | '3d' | 'range:AAAA-MM-GG:AAAA-MM-GG' (estremi facoltativi);
   * `columnDateRange()` lo traduce nelle date da passare al server.
   */
  dateRange?: boolean
}

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const ddmm = (iso: string) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '…')

/** Valore di un campo `dateRange` → estremi (inclusi) del giorno locale, per i filtri del server. */
export function columnDateRange(value: string): { after?: string; before?: string } {
  const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return isoDay(d) }
  if (value === 'today') return { after: day(0), before: day(0) }
  if (value === 'yesterday') return { after: day(-1), before: day(-1) }
  if (value === '3d') return { after: day(-2), before: day(0) }
  if (value.startsWith('range:')) {
    const [, from = '', to = ''] = value.split(':')
    return { ...(from ? { after: from } : {}), ...(to ? { before: to } : {}) }
  }
  return {}
}

/** Campo della riga di ricerca: aggiorna il valore dopo una breve pausa. */
function ColumnSearchInput({ field, label }: { field: ColumnSearchField; label: string }) {
  const theme = useTheme()
  const [v, setV] = React.useState(field.value)
  React.useEffect(() => { setV(field.value) }, [field.value])
  React.useEffect(() => {
    if (v === field.value || field.options) return
    const t = window.setTimeout(() => field.onChange(v), 300)
    return () => window.clearTimeout(t)
  }, [v]) // eslint-disable-line react-hooks/exhaustive-deps
  const stop = (e: React.SyntheticEvent) => e.stopPropagation()
  const set = Boolean(field.value)
  const sx: SxProps<Theme> = {
    display: 'block', width: '100%', minWidth: 0, height: 30, m: 0, px: '8px', boxSizing: 'border-box', border: '1px solid', borderRadius: '6px',
    fontFamily: theme.typography.fontFamily, fontSize: 12, fontWeight: 400, lineHeight: '28px', color: 'text.primary', outline: 'none', boxShadow: 'none',
    borderColor: set ? 'archie.fieldLine' : 'divider', bgcolor: set ? 'archie.field' : 'archie.surface2',
    '&::placeholder': { color: 'text.disabled', opacity: 1 },
    '&:hover': { borderColor: set ? 'archie.fieldLine' : 'archie.borderStrong' },
    '&:focus': { borderColor: 'primary.main', bgcolor: 'background.paper', boxShadow: (t: Theme) => (t.palette as unknown as { archie: { focusRing: string } }).archie.focusRing },
  }
  const common = { draggable: false, onMouseDown: stop, onClick: stop, onKeyDown: stop, onKeyUp: stop, onDragStart: (e: React.DragEvent) => { e.preventDefault(); e.stopPropagation() }, 'aria-label': `Cerca in ${label}` }
  if (field.dateRange) return <ColumnDateRangeInput field={field} sx={sx} common={common} />
  if (field.options) {
    return (
      <Box component="select" value={field.value} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => field.onChange(e.target.value)} {...common}
        sx={[sx, { appearance: 'none', pr: '24px', cursor: 'pointer',
          backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'><path d='M3 4.5l3 3 3-3' fill='none' stroke='${theme.palette.text.secondary}' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/></svg>`)}")`,
          backgroundPosition: 'right 7px center', backgroundSize: '11px 11px', backgroundRepeat: 'no-repeat' }] as SxProps<Theme>}>
        <option value="">{field.allLabel ?? 'Tutti'}</option>
        {field.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </Box>
    )
  }
  return <Box component="input" value={v} placeholder={field.placeholder ?? 'Cerca…'} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setV(e.target.value)} {...common} sx={sx} />
}



/** Campo di data della riga di ricerca: preset nell'elenco, «Intervallo…» apre il dal/al. */
function ColumnDateRangeInput({ field, sx, common }: { field: ColumnSearchField; sx: SxProps<Theme>; common: Record<string, unknown> }) {
  const theme = useTheme()
  const ref = React.useRef<HTMLSelectElement | null>(null)
  const [open, setOpen] = React.useState(false)
  const cur = field.value.startsWith('range:') ? field.value.split(':') : null
  const [from, setFrom] = React.useState(cur?.[1] ?? '')
  const [to, setTo] = React.useState(cur?.[2] ?? '')
  const rangeLabel = cur ? `${ddmm(cur[1] ?? '')} – ${ddmm(cur[2] ?? '')}` : null
  const stop = (e: React.SyntheticEvent) => e.stopPropagation()
  const inputSx = { height: 30, px: '8px', border: '1px solid', borderColor: 'divider', borderRadius: '6px', fontFamily: theme.typography.fontFamily, fontSize: 12, color: 'text.primary', bgcolor: 'background.paper', colorScheme: theme.palette.mode }
  return (
    <>
      <Box component="select" ref={ref} value={cur ? field.value : field.value} {...common}
        onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
          const v = e.target.value
          if (v === '__range') { setFrom(cur?.[1] ?? ''); setTo(cur?.[2] ?? ''); setOpen(true); return }
          field.onChange(v)
        }}
        sx={[sx, { appearance: 'none', pr: '24px', cursor: 'pointer',
          backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'><path d='M3 4.5l3 3 3-3' fill='none' stroke='${theme.palette.text.secondary}' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/></svg>`)}")`,
          backgroundPosition: 'right 7px center', backgroundSize: '11px 11px', backgroundRepeat: 'no-repeat' }] as SxProps<Theme>}>
        <option value="">{field.allLabel ?? 'Tutte'}</option>
        <option value="today">Oggi</option>
        <option value="yesterday">Ieri</option>
        <option value="3d">Ultimi 3 giorni</option>
        {cur ? <option value={field.value}>{rangeLabel}</option> : null}
        <option value="__range">Intervallo…</option>
      </Box>
      <Popover open={open} anchorEl={ref.current} onClose={() => setOpen(false)} anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        onMouseDown={stop} onClick={stop} onKeyDown={stop} slotProps={{ paper: { sx: { mt: 0.5, p: 1.5, display: 'grid', gap: 1, minWidth: 220 } } }}>
        <Box component="label" sx={{ display: 'grid', gap: 0.5, fontSize: 12, color: 'text.secondary' }}>Dal
          <Box component="input" type="date" value={from} max={to || undefined} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFrom(e.target.value)} sx={inputSx} />
        </Box>
        <Box component="label" sx={{ display: 'grid', gap: 0.5, fontSize: 12, color: 'text.secondary' }}>Al
          <Box component="input" type="date" value={to} min={from || undefined} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTo(e.target.value)} sx={inputSx} />
        </Box>
        <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1, mt: 0.5 }}>
          <Box component="button" type="button" onClick={() => setOpen(false)} sx={{ height: 28, px: 1.25, border: 0, borderRadius: '6px', bgcolor: 'transparent', color: 'text.secondary', fontSize: 12, fontWeight: 550, cursor: 'pointer', fontFamily: 'inherit' }}>Annulla</Box>
          <Box component="button" type="button" disabled={!from && !to} onClick={() => { field.onChange(`range:${from}:${to}`); setOpen(false) }}
            sx={{ height: 28, px: 1.5, border: 0, borderRadius: '6px', bgcolor: 'primary.main', color: 'primary.contrastText', fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', '&:disabled': { opacity: 0.45, cursor: 'default' } }}>Applica</Box>
        </Box>
      </Popover>
    </>
  )
}

// ─── ColumnFilterConfig ──────────────────────────────────────────────────────
// Configurazione del filtro URL per una singola colonna.
// Passata da ogni pagina tramite filterConfig in ServerDataGridProps.

export type ColumnFilterConfig = {
  /** Valore attivo del filtro (stringa, numero, o '' per nessun filtro) */
  value: string | number | ''
  /** Etichetta mostrata nel menu (es. "Filtra per stato") */
  label?: string
  /** Callback per impostare il valore del filtro */
  onSet: (value: string | number | '') => void
  /** Callback per resettare il filtro */
  onReset: () => void
  /** Contenuto del popover filtro (es. <Select>, <TextField>) — se omesso mostra solo Reset */
  children?: React.ReactNode
}

// ─── CustomColumnMenu ─────────────────────────────────────────────────────────
// Sostituisce il menu nativo di MUI con voci personalizzate:
//   • Ordina A → Z / Z → A
//   • Nascondi colonna
//   • Gestisci colonne (apre ColumnCustomizerPanel)
// Viene registrato nel DataGrid tramite slots.columnMenu — il drag nativo
// delle colonne rimane completamente intatto.

type CustomColumnMenuExtraProps = {
  onOpenColumnPanel?: (anchor: HTMLElement) => void
  filterConfig?: Record<string, ColumnFilterConfig>
  onSortModelChange: (model: import('@mui/x-data-grid').GridSortModel) => void
  sortModel: import('@mui/x-data-grid').GridSortModel
  onColumnVisibilityModelChange: (model: import('@mui/x-data-grid').GridColumnVisibilityModel) => void
  columnVisibilityModel: import('@mui/x-data-grid').GridColumnVisibilityModel
}

function CustomColumnMenu(props: GridColumnMenuProps & CustomColumnMenuExtraProps) {
  const {
    hideMenu,
    colDef,
    onOpenColumnPanel,
    onSortModelChange,
    sortModel,
    onColumnVisibilityModelChange,
    columnVisibilityModel,
    filterConfig,
    open,
    id,
    labelledby,
    ...rest
  } = props

  if (!open) return null

  const currentSort = sortModel[0]?.field === colDef.field ? sortModel[0]?.sort : null

  // BUG (segnalato): tutti e tre gli handler chiamavano hideMenu con un
  // oggetto finto `{} as React.MouseEvent` invece del vero evento di click.
  // MUI internamente fa `event.stopPropagation()` dentro hideMenu — su un
  // oggetto senza quel metodo lancia un TypeError non catturato, che
  // interrompe l'handler PRIMA che la riga successiva (onColumnVisibility-
  // ModelChange / onOpenColumnPanel) venga eseguita. Risultato: "Nascondi
  // colonna" e "Gestisci colonne" non facevano assolutamente nulla al click.
  // Fix: inoltrare il vero evento ricevuto da ciascun MenuItem.
  const handleSort = (e: React.MouseEvent, dir: 'asc' | 'desc') => {
    hideMenu?.(e)
    onSortModelChange([{ field: colDef.field, sort: dir }])
  }

  const handleHide = (e: React.MouseEvent) => {
    hideMenu?.(e)
    onColumnVisibilityModelChange({ ...columnVisibilityModel, [colDef.field]: false })
  }

  const handleOpenPanel = (e: React.MouseEvent<HTMLElement>) => {
    // Cattura l'anchor PRIMA di hideMenu: una volta chiuso il menu, il nodo
    // DOM del MenuItem viene smontato e currentTarget diventerebbe inutilizzabile.
    const anchor = e.currentTarget
    hideMenu?.(e)
    onOpenColumnPanel?.(anchor)
  }

  return (
    <Box id={id} role="menu" aria-labelledby={labelledby} {...(rest as object)}>
      {colDef.sortable !== false && <>
        <MenuItem dense onClick={(e) => handleSort(e, 'asc')} selected={currentSort === 'asc'}
          role="menuitem">
          <ListItemIcon><ArrowUpwardIcon fontSize="small" /></ListItemIcon>
          <ListItemText>Ordina A → Z</ListItemText>
        </MenuItem>
        <MenuItem dense onClick={(e) => handleSort(e, 'desc')} selected={currentSort === 'desc'}
          role="menuitem">
          <ListItemIcon><ArrowDownwardIcon fontSize="small" /></ListItemIcon>
          <ListItemText>Ordina Z → A</ListItemText>
        </MenuItem>
        <Divider />
      </>}
      <MenuItem dense onClick={handleHide} role="menuitem">
        <ListItemIcon><VisibilityOffIcon fontSize="small" /></ListItemIcon>
        <ListItemText>Nascondi colonna</ListItemText>
      </MenuItem>

      {onOpenColumnPanel && <>
        <Divider />
        <MenuItem dense onClick={handleOpenPanel} role="menuitem">
          <ListItemIcon><ViewColumnIcon fontSize="small" /></ListItemIcon>
          <ListItemText>Gestisci colonne</ListItemText>
        </MenuItem>
      </>}

    </Box>
  )
}


// ─── ColumnHeader ─────────────────────────────────────────────────────────────
// Layout unificato per ogni colonna:
//   [label + freccia sort inline]  [spazio]  [imbuto?]  [gap]  [kebab tramite menu]
//
// pointer-events: none sul testo → il drag nativo MUI funziona.
// L'imbuto appare solo se la colonna ha un filterConfig.
// La freccia sort (▲▼) appare inline accanto al label se la colonna è ordinata.

function ColumnHeader({
  params,
  fc,
  sortDir,
  search,
}: {
  params: GridColumnHeaderParams
  fc?: ColumnFilterConfig
  sortDir?: 'asc' | 'desc' | null
  /** undefined = riga di ricerca chiusa; null = aperta ma colonna senza campo. */
  search?: ColumnSearchField | null
}) {
  const [filterAnchor, setFilterAnchor] = React.useState<HTMLElement | null>(null)
  const filterActive = Boolean(fc && fc.value !== '' && fc.value != null)
  const campo = useDrawerAppearance() === 'campo'

  if (campo) {
    // Restyle "Campo sterile": etichetta 12/550, freccia solo sulla colonna
    // ordinata, imbuto a destra visibile al passaggio o se il filtro è attivo.
    const align = params.colDef.headerAlign
    const head = (
      <>
        <Box component="span" sx={{
          display: 'inline-flex', alignItems: 'center', gap: '4px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          flex: 1, minWidth: 0, pr: fc ? '26px' : 0, pointerEvents: 'none', userSelect: 'none',
          fontSize: 12, fontWeight: 550, letterSpacing: 0, color: sortDir ? 'text.primary' : 'text.secondary',
          justifyContent: align === 'right' ? 'flex-end' : align === 'center' ? 'center' : undefined,
        }}>
          {params.colDef.headerName ?? params.field}
          {sortDir === 'asc' && <ArrowUpwardIcon sx={{ fontSize: 13, flexShrink: 0, color: 'primary.main' }} />}
          {sortDir === 'desc' && <ArrowDownwardIcon sx={{ fontSize: 13, flexShrink: 0, color: 'primary.main' }} />}
        </Box>
        {fc && (
          <>
            <Tooltip title={fc.label ?? 'Filtra'}>
              <IconButton
                size="small"
                tabIndex={-1}
                draggable={false}
                onDragStart={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => { e.stopPropagation(); setFilterAnchor(e.currentTarget) }}
                className={`campo-hf${filterActive ? ' is-on' : ''}${filterAnchor ? ' is-open' : ''}`}
                sx={{
                  position: 'absolute', right: 4, top: '50%', transform: 'translateY(-50%)', zIndex: 1, pointerEvents: 'auto',
                  width: 22, height: 22, p: 0, borderRadius: '5px', border: '1px solid transparent', color: 'text.disabled',
                  opacity: filterActive || filterAnchor ? 1 : 0, transition: 'opacity .12s',
                  '.MuiDataGrid-columnHeader:hover &': { opacity: 1 },
                  '&:hover': { color: 'text.primary', bgcolor: 'background.paper', borderColor: 'divider' },
                  '&.is-open': { color: 'text.primary', bgcolor: 'background.paper', borderColor: 'archie.borderStrong' },
                  '&.is-on': { color: 'primary.main', bgcolor: 'archie.field', borderColor: 'archie.fieldLine' },
                }}
                aria-label={fc.label ?? 'Filtra'}
              >
                <FilterAltOutlinedIcon sx={{ fontSize: 14 }} />
              </IconButton>
            </Tooltip>
            <Popover
              open={Boolean(filterAnchor)}
              anchorEl={filterAnchor}
              onClose={() => setFilterAnchor(null)}
              onClick={(e) => e.stopPropagation()}
              anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
              transformOrigin={{ vertical: 'top', horizontal: 'right' }}
              slotProps={{ paper: { sx: { p: 0.75, mt: 0.5, minWidth: 248 } } }}
            >
              <Box>{fc.children}</Box>
              {filterActive ? (
                <Box sx={{ display: 'flex', justifyContent: 'flex-start', pt: 0.75, mt: 0.5, borderTop: '1px solid', borderColor: 'divider' }}>
                  <Box component="button" type="button" onClick={() => { setFilterAnchor(null); fc.onReset() }}
                    sx={{ border: 0, bgcolor: 'transparent', color: 'text.secondary', font: 'inherit', fontSize: 12, fontWeight: 550, cursor: 'pointer', px: 0.5, height: 26, borderRadius: '5px', '&:hover': { color: 'text.primary', bgcolor: 'archie.surface2' } }}>
                    Rimuovi filtro
                  </Box>
                </Box>
              ) : null}
            </Popover>
          </>
        )}
      </>
    )
    if (search === undefined) return head
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%' }}>
        <Box sx={{ position: 'relative', display: 'flex', alignItems: 'center', height: 34, flex: 'none' }}>{head}</Box>
        <Box className="cs-row" sx={{ flex: 1, display: 'flex', alignItems: 'center', mx: '-1px' }}>
          {search ? <ColumnSearchInput field={search} label={String(params.colDef.headerName ?? params.field)} /> : null}
        </Box>
      </Box>
    )
  }

  // Spazio riservato a destra del testo, SEMPRE per 2 icone (imbuto + kebab),
  // indipendentemente da quali colonne del grid abbiano effettivamente un
  // filterConfig. Prima era condizionale (fc ? 2 : 1): colonne senza filtro
  // avevano meno padding, quindi il testo poteva estendersi più vicino ai "..."
  // rispetto alle colonne con filtro — la stessa griglia mostrava distanze
  // label↔kebab diverse da colonna a colonna. Costante = coerente ovunque.
  const rightPad = 40  // 20px per icona × 2 slot (imbuto sempre riservato, kebab sempre riservato)

  return (
    <>
      {/* Label + freccia sort — pointer-events: none per non bloccare il drag */}
      <span style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 2,
        fontWeight: 700,
        letterSpacing: '-0.01em',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
        flex: 1,
        minWidth: 0,
        justifyContent: params.colDef.headerAlign === 'right' ? 'flex-end' : params.colDef.headerAlign === 'center' ? 'center' : undefined,
        paddingRight: rightPad,
        pointerEvents: 'none',
        userSelect: 'none',
      }}>
        {params.colDef.headerName ?? params.field}
        {sortDir === 'asc'  && <ArrowUpwardIcon   sx={{ fontSize: 11, flexShrink: 0, opacity: 0.7 }} />}
        {sortDir === 'desc' && <ArrowDownwardIcon sx={{ fontSize: 11, flexShrink: 0, opacity: 0.7 }} />}
      </span>

      {/* Imbuto filtro — posizionato a destra, prima del gap kebab */}
      {fc && (
        <>
          <Tooltip title={filterActive ? `${fc.label ?? 'Filtro'}: attivo` : (fc.label ?? 'Filtra')} arrow>
            <IconButton
              size="small"
              // tabIndex -1 come i pulsanti nativi MUI dell'header (Ordina,
              // Menù colonna): un discendente tabbabile (tabindex=0) dentro
              // l'header impedisce a Chromium di avviare il drag nativo, e le
              // colonne con filtro non si potevano più spostare.
              tabIndex={-1}
              draggable={false}
              onDragStart={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => { e.stopPropagation(); setFilterAnchor(e.currentTarget) }}
              sx={{
                position: 'absolute',
                right: 22,        // 2px margine + 18px spazio kebab MUI
                top: '50%',
                transform: 'translateY(-50%)',
                p: 0.25,
                color: filterActive ? '#b45309' : 'text.disabled',
                fontWeight: filterActive ? 700 : 400,
                opacity: filterActive ? 1 : 0,
                zIndex: 1,
                pointerEvents: 'auto',
                '.MuiDataGrid-columnHeader:hover &': { opacity: 1 },
                '&:hover': { color: 'primary.main', opacity: '1 !important' },
              }}
              aria-label={fc.label ?? 'Filtro'}
            >
              <FilterListIcon sx={{ fontSize: 13 }} />
            </IconButton>
          </Tooltip>

          <Popover
            open={Boolean(filterAnchor)}
            anchorEl={filterAnchor}
            onClose={() => setFilterAnchor(null)}
            onClick={(e) => e.stopPropagation()}
            anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
            transformOrigin={{ vertical: 'top', horizontal: 'left' }}
            PaperProps={{ sx: { p: 1.5, minWidth: 200, borderRadius: 1.5, boxShadow: '0 4px 16px rgba(15,23,42,0.12)', border: '1px solid', borderColor: 'divider' } }}
          >
            <Box sx={{ mb: 0.5 }}>{fc.children}</Box>
            {filterActive && (
              <Box
                onClick={() => { setFilterAnchor(null); fc.onReset() }}
                sx={{ mt: 0.75, display: 'flex', alignItems: 'center', gap: 0.5, cursor: 'pointer', color: 'text.secondary', fontSize: '0.75rem', '&:hover': { color: 'error.main' } }}
              >
                <FilterListIcon sx={{ fontSize: 12 }} />
                Reset filtro
              </Box>
            )}
          </Popover>
        </>
      )}
    </>
  )
}


export type ServerDataGridProps<R extends GridValidRowModel> = Props<R>

export default function ServerDataGrid<R extends GridValidRowModel>(props: Props<R>) {
  const {
    rows,
    columns,
    loading,
    rowCount,
    paginationModel,
    onPaginationModelChange,
    sortModel,
    onSortModelChange,
    onRowClick,
    onRowOpen,
    onRowContextMenu,
    height = '100%',
    autoHeight,
    deletedField = 'deleted_at',
    getRowClassName: getRowClassNameExtra,
    getRowId,
    sx,
    slots,
    slotProps,
    density,
    rowHeight,
    defaultHiddenColumns,
    zebra = false,
    checkboxSelection,
    rowSelectionModel,
    onRowSelectionModelChange,
    columnVisibilityModel: externalVisibility,
    emptyState,
    pageKey,
    username,
    footerLabel,
    colPrefsRef,
    onOpenColumnPanel,
    filterConfig,
    columnSearch,
  } = props

  const persistEnabled = Boolean(pageKey)
  const campo = useDrawerAppearance() === 'campo'
  const colPrefs = useColumnPrefs(pageKey ?? '__none__', username)
  const gridRef = React.useRef<HTMLDivElement | null>(null)

  // Espone colPrefs verso EntityListCard tramite ref
  React.useEffect(() => {
    if (colPrefsRef) colPrefsRef.current = colPrefs
  }, [colPrefsRef, colPrefs])

  // Merge: preferenze utente + override esterno (es. cestino forzato)
  const mergedVisibility: GridColumnVisibilityModel = {
    ...Object.fromEntries((defaultHiddenColumns ?? []).map((f) => [f, false])),
    ...colPrefs.columnVisibilityModel,
    ...externalVisibility,
  }

  // Applica ordine e larghezze salvati
  const orderedColumns = persistEnabled ? applyColumnOrder(columns, colPrefs.columnOrder) : columns
  const sizedColumns = persistEnabled
    ? applyColumnWidths(orderedColumns, colPrefs.columnWidths ?? {})
    : orderedColumns

  // Drag & drop manuale delle colonne (HTML5 API — compatibile con MUI X Community)
  useColumnDragReorder({
    gridRef,
    columns: sizedColumns,
    onReorder: colPrefs.saveOrder,
    enabled: persistEnabled,
  })

  // Inietta ColumnHeader su ogni colonna: label+freccia sort inline, imbuto se filterConfig
  const columnsWithHeader = React.useMemo(() => {
    if (!persistEnabled) return sizedColumns
    const sortField = sortModel[0]?.field
    const sortDir   = sortModel[0]?.sort ?? null
    return sizedColumns.map((col) => {
      const fc = filterConfig?.[col.field]
      const colSortDir = col.field === sortField ? sortDir : null
      return {
        ...col,
        renderHeader: col.renderHeader ?? ((params: GridColumnHeaderParams) => (
          <ColumnHeader params={params} fc={fc} sortDir={colSortDir} search={columnSearch?.open ? (columnSearch.fields[col.field] ?? null) : undefined} />
        )),
      } as typeof col
    })
  }, [sizedColumns, persistEnabled, filterConfig, sortModel, columnSearch])

  // Ref per tracciare l'ordine corrente senza re-render
  const currentOrderRef = React.useRef<string[]>([])
  React.useEffect(() => {
    currentOrderRef.current = columnsWithHeader.map((c) => c.field)
  })

  const handleColumnOrderChange = React.useCallback(
    (params: GridColumnOrderChangeParams) => {
      if (!persistEnabled) return
      const next = [...currentOrderRef.current]
      const from = next.indexOf(params.column.field)
      if (from === -1) return
      next.splice(from, 1)
      next.splice(params.targetIndex, 0, params.column.field)
      colPrefs.saveOrder(next)
    },
    [persistEnabled, colPrefs],
  )

  const handleColumnWidthChange = React.useCallback(
    (params: GridColumnResizeParams) => {
      if (!persistEnabled) return
      colPrefs.saveWidth(params.colDef.field, params.width)
    },
    [persistEnabled, colPrefs],
  )



  const LoadingOverlay = () => (
    <Box sx={{ width: '100%', position: 'absolute', top: 0, left: 0 }}>
      <LinearProgress />
    </Box>
  )

  const NoRowsOverlay = emptyState
    ? () => (
        <Box
          sx={{
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            p: 3,
          }}
        >
          <EmptyStatePanel
            title={emptyState.title}
            subtitle={emptyState.subtitle}
            action={emptyState.action}
            compact
          />
        </Box>
      )
    : undefined

  const inferredFooterLabel = React.useMemo(() => {
    if (footerLabel?.trim()) return footerLabel.trim()

    const labels: Record<string, string> = {
      customers: 'Clienti',
      sites: 'Siti',
      contacts: 'Contatti',
      inventories: 'Inventari',
      inventory: 'Inventari',
      issues: 'Issue',
      audit: 'Eventi',
      trash: 'Elementi',
    }

    return pageKey ? labels[pageKey] || 'Risultati' : 'Risultati'
  }, [footerLabel, pageKey])

  const resolvedSlots: DataGridProps<R>['slots'] = {
    loadingOverlay: slots?.loadingOverlay ?? LoadingOverlay,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ...(persistEnabled ? { columnMenu: CustomColumnMenu as any } : {}),
    ...(slots || {}),
    ...(NoRowsOverlay ? { noRowsOverlay: NoRowsOverlay } : {}),
  }

  const columnMenuSlotProps = persistEnabled ? {
    columnMenu: {
      onOpenColumnPanel,
      onSortModelChange,
      sortModel,
      onColumnVisibilityModelChange: colPrefs.onColumnVisibilityModelChange,
      columnVisibilityModel: colPrefs.columnVisibilityModel,
      filterConfig,
    } as CustomColumnMenuExtraProps,
  } : {}

  const baseSx: SxProps<Theme> = {
    '& .MuiTablePagination-selectLabel': { display: 'none' },
    '& .MuiTablePagination-select': { display: 'none' },
    '& .MuiTablePagination-input': { display: 'none' },
    '& .MuiTablePagination-spacer': { display: 'none' },
    height: '100%',
    border: 'none',
    '& .MuiDataGrid-columnHeaders': {
      backgroundColor: 'rgba(15,23,42,0.022)',
      borderBottom: '1px solid rgba(15,23,42,0.08)',
    },
    '& .MuiDataGrid-columnHeader.col-drag-over': {
      backgroundColor: (theme: Theme) => alpha(theme.palette.primary.main, 0.12),
      outline: (theme: Theme) => `2px solid ${alpha(theme.palette.primary.main, 0.5)}`,
      outlineOffset: '-2px',
    },
    // Necessario per il posizionamento assoluto dell'imbuto filtro
    '& .MuiDataGrid-columnHeader': { position: 'relative' },
    // Nasconde la freccia sort nativa — la mostriamo inline nel renderHeader
    '& .MuiDataGrid-sortIcon': { display: 'none' },
    '& .MuiDataGrid-columnHeaderSortIcon': { display: 'none' },
    '& .MuiDataGrid-columnHeaderTitle': {
      fontWeight: 700,
      letterSpacing: '-0.01em',
    },
    '& .MuiDataGrid-cell': {
      display: 'flex',
      alignItems: 'center',
      py: 0.25,
    },
    '& .MuiDataGrid-main': { display: 'flex', flexDirection: 'column', minHeight: 0 },
    '& .MuiDataGrid-virtualScroller': { flex: 1, minHeight: 0 },
    '& .MuiDataGrid-virtualScrollerContent': { pb: 0.75 },
    '& .MuiDataGrid-footerContainer': {
      mt: 'auto',
      minHeight: 56,
      px: 1,
      borderTop: '1px solid',
      borderColor: 'divider',
      backgroundColor: 'rgba(15,23,42,0.012)',
    },
    '& .row-deleted': { opacity: 0.55 },
    '& .row-deleted .MuiDataGrid-cell': { textDecoration: 'line-through' },
    // Rimuove outline/bordo sulla cella quando la riga viene cliccata
    '& .MuiDataGrid-cell:focus, & .MuiDataGrid-cell:focus-within': {
      outline: 'none !important',
    },
    '& .MuiDataGrid-columnHeader:focus, & .MuiDataGrid-columnHeader:focus-within': {
      outline: 'none !important',
    },
    ...(zebra
      ? {
          '& .row-odd': {
            backgroundColor: (theme: Theme) => alpha(theme.palette.primary.main, 0.03),
          },
        }
      : {}),
    '& .MuiDataGrid-row:hover': {
      backgroundColor: (theme: Theme) => alpha(theme.palette.primary.main, 0.06),
    },
  }

  // Restyle "Campo sterile" (DESIGN.md › Data table): intestazione su paper 2,
  // righe 40px con filo, hover tenue, selezione nel colore "campo", niente
  // menu a tre puntini (le colonne si gestiscono dal pulsante Colonne).
  const campoSx: SxProps<Theme> = campo ? {
    '& .MuiDataGrid-columnHeaders, & .MuiDataGrid-columnHeader, & .MuiDataGrid-columnHeaders .MuiDataGrid-filler, & .MuiDataGrid-scrollbarFiller--header': { backgroundColor: (t: Theme) => (t.palette as unknown as { archie: { surface2: string } }).archie.surface2 },
    // Un solo filo sotto l'intestazione e uno sotto ogni riga (niente doppi bordi).
    '& .MuiDataGrid-columnHeaders': { borderBottom: 0 },
    '& .MuiDataGrid-columnHeader, & .MuiDataGrid-columnHeaders .MuiDataGrid-filler': { borderTop: 0, borderBottom: '1px solid', borderBottomColor: 'divider' },
    '& .MuiDataGrid-columnHeader': { px: '7px', color: 'text.secondary', fontSize: 12, fontWeight: 550 },
    '& .MuiDataGrid-columnHeader[aria-colindex="1"]': { pl: '16px' },
    '& .MuiDataGrid-columnHeaderTitleContainerContent > span': { fontWeight: '550 !important', letterSpacing: 0 },
    '& .MuiDataGrid-columnHeaderTitle': { fontWeight: 550, letterSpacing: 0 },
    '& .MuiDataGrid-columnSeparator': { opacity: 0 },
    '& .MuiDataGrid-columnHeader:hover .MuiDataGrid-columnSeparator': { opacity: 1, color: 'divider' },
    '& .MuiDataGrid-menuIcon, & .MuiDataGrid-iconButtonContainer': { display: 'none' },
    '& .MuiDataGrid-cell': { px: '12px', py: 0, fontSize: 13, borderTop: 0, borderBottom: '1px solid', borderBottomColor: 'divider' },
    '& .MuiDataGrid-row, & .MuiDataGrid-row--firstVisible .MuiDataGrid-cell': { borderTop: 0 },
    '& .MuiDataGrid-row:hover': { backgroundColor: (t: Theme) => (t.palette as unknown as { archie: { surface2: string } }).archie.surface2 },
    ...(columnSearch?.open ? {
      '& .MuiDataGrid-columnHeaderDraggableContainer, & .MuiDataGrid-columnHeaderTitleContainer, & .MuiDataGrid-columnHeaderTitleContainerContent': { height: '100%', width: '100%', alignItems: 'stretch', overflow: 'visible' },
      // L'anello di focus dei campi (3px) non va tagliato dai contenitori dell'intestazione.
      '& .MuiDataGrid-columnHeader:has(input:focus, select:focus)': { overflow: 'visible', zIndex: 2 },
      '& .MuiDataGrid-columnHeader': { borderBottomColor: (t: Theme) => (t.palette as unknown as { archie: { borderStrong: string } }).archie.borderStrong },
      // Riga di ricerca: fascia bianca continua sotto le etichette (come .colsearch).
      '& .MuiDataGrid-columnHeader, & .MuiDataGrid-columnHeaders .MuiDataGrid-filler, & .MuiDataGrid-scrollbarFiller--header': {
        background: (t: Theme) => `linear-gradient(to bottom, ${(t.palette as unknown as { archie: { surface2: string } }).archie.surface2} 0 34px, ${t.palette.background.paper} 34px)`,
      },
      // Il separatore fra le colonne resta all'altezza delle etichette, non scende nella riga di ricerca.
      '& .MuiDataGrid-columnHeaders .MuiDataGrid-columnSeparator': { top: '0 !important', bottom: 'auto !important', height: '34px !important', minHeight: '0 !important' },
      '& .MuiDataGrid-columnHeader[aria-colindex="1"]': { pl: '10px' },
      '& .MuiDataGrid-columnHeader[aria-colindex="1"] .MuiDataGrid-columnHeaderTitleContainerContent > div > div:first-of-type': { pl: '6px' },
    } : {}),
    '& .MuiDataGrid-row.Mui-selected, & .MuiDataGrid-row.Mui-selected:hover': {
      backgroundColor: (t: Theme) => (t.palette as unknown as { archie: { field: string } }).archie.field,
      boxShadow: 'none', // la barra di 3px del tema è per le tabelle non migrate
    },
    ...(autoHeight ? { '& .MuiDataGrid-main': { minHeight: 160 } } : {}),
    '& .MuiDataGrid-row.Mui-selected .MuiDataGrid-cell': { borderBottomColor: (t: Theme) => (t.palette as unknown as { archie: { fieldLine: string } }).archie.fieldLine },
    // Filo superiore: è il bordo inferiore della riga precedente (una sola linea, come sotto).
    '& .MuiDataGrid-row:has(+ .MuiDataGrid-row.Mui-selected) .MuiDataGrid-cell': { borderBottomColor: (t: Theme) => (t.palette as unknown as { archie: { fieldLine: string } }).archie.fieldLine },
    // Prima riga: il filo superiore è il bordo inferiore dell'intestazione, ricolorato
    // (un filo in più dentro la riga si sommerebbe a quel bordo e sembrerebbe di 2px).
    '& .MuiDataGrid-main:has(.MuiDataGrid-row--firstVisible.Mui-selected) :is(.MuiDataGrid-columnHeader, .MuiDataGrid-columnHeaders .MuiDataGrid-filler, .MuiDataGrid-scrollbarFiller--header)': {
      borderBottomColor: (t: Theme) => `${(t.palette as unknown as { archie: { fieldLine: string } }).archie.fieldLine} !important`,
    },
    '& .MuiDataGrid-row.Mui-selected .MuiDataGrid-cell[data-colindex="0"]': {
      boxShadow: (t: Theme) => `inset 1px 0 0 ${(t.palette as unknown as { archie: { fieldLine: string } }).archie.fieldLine}`,
    },
    '& .row-odd': { backgroundColor: 'transparent' },
    '& .MuiDataGrid-virtualScrollerContent': { pb: 0 },
  } : {}

  const mergedSx: SxProps<Theme> = sx
    ? Array.isArray(sx)
      ? [baseSx, campoSx, ...sx]
      : [baseSx, campoSx, sx]
    : [baseSx, campoSx]

  const rowMap = React.useMemo(() => {
    const map = new Map<string, R>()
    const resolveRowId = (row: R): GridRowId => {
      if (getRowId) return getRowId(row)
      return (row as { id?: GridRowId }).id as GridRowId
    }
    for (const row of rows) {
      const rowId = resolveRowId(row)
      if (rowId !== undefined && rowId !== null) map.set(String(rowId), row)
    }
    return map
  }, [rows, getRowId])

  const touchTimerRef = React.useRef<number | null>(null)
  const suppressNextRowClickRef = React.useRef(false)
  const touchStartRef = React.useRef<{ x: number; y: number; rowId: string } | null>(null)
  const LONG_PRESS_MS = 450
  const MOVE_TOLERANCE_PX = 10

  const clearTouchTimer = React.useCallback(() => {
    if (touchTimerRef.current !== null) {
      window.clearTimeout(touchTimerRef.current)
      touchTimerRef.current = null
    }
  }, [])

  const resolveRowFromTarget = React.useCallback(
    (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return null
      const rowEl = target.closest('[role="row"][data-id]') as HTMLElement | null
      const rowId = rowEl?.getAttribute('data-id')
      if (!rowId) return null
      const row = rowMap.get(rowId)
      if (!row) return null
      return { row, rowId }
    },
    [rowMap],
  )

  const handleGridContextMenu = React.useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      if (!onRowContextMenu) return
      event.preventDefault()
      event.stopPropagation()
      const resolved = resolveRowFromTarget(event.target)
      if (!resolved) return
      onRowContextMenu(resolved.row, event as React.MouseEvent<HTMLElement>)
    },
    [onRowContextMenu, resolveRowFromTarget],
  )

  const handleTouchStart = React.useCallback(
    (event: React.TouchEvent<HTMLDivElement>) => {
      if (!onRowContextMenu) return
      if (event.touches.length !== 1) return
      const touch = event.touches[0]
      const resolved = resolveRowFromTarget(event.target)
      if (!resolved) return

      suppressNextRowClickRef.current = false
      touchStartRef.current = { x: touch.clientX, y: touch.clientY, rowId: resolved.rowId }
      clearTouchTimer()
      touchTimerRef.current = window.setTimeout(() => {
        const current = touchStartRef.current
        if (!current) return
        const row = rowMap.get(current.rowId)
        if (!row) return
        suppressNextRowClickRef.current = true
        window.setTimeout(() => {
          suppressNextRowClickRef.current = false
        }, 700)
        onRowContextMenu(
          row,
          { clientX: current.x, clientY: current.y } as unknown as React.MouseEvent<HTMLElement>,
        )
      }, LONG_PRESS_MS)
    },
    [onRowContextMenu, resolveRowFromTarget, clearTouchTimer, rowMap],
  )

  const handleTouchMove = React.useCallback(
    (event: React.TouchEvent<HTMLDivElement>) => {
      const start = touchStartRef.current
      if (!start || event.touches.length !== 1) return
      const touch = event.touches[0]
      const movedX = Math.abs(touch.clientX - start.x)
      const movedY = Math.abs(touch.clientY - start.y)
      if (movedX > MOVE_TOLERANCE_PX || movedY > MOVE_TOLERANCE_PX) {
        clearTouchTimer()
        touchStartRef.current = null
      }
    },
    [clearTouchTimer],
  )

  const handleTouchEnd = React.useCallback(() => {
    clearTouchTimer()
    touchStartRef.current = null
  }, [clearTouchTimer])

  React.useEffect(() => () => clearTouchTimer(), [clearTouchTimer])

  return (
    <Box
      ref={gridRef}
      sx={autoHeight ? { minHeight: 0, display: 'flex', flexDirection: 'column', flex: 'none' } : { height, minHeight: 0, display: 'flex', flexDirection: 'column', flex: 1 }}
      onContextMenu={onRowContextMenu ? handleGridContextMenu : undefined}
      onTouchStart={onRowContextMenu ? handleTouchStart : undefined}
      onTouchMove={onRowContextMenu ? handleTouchMove : undefined}
      onTouchEnd={onRowContextMenu ? handleTouchEnd : undefined}
      onTouchCancel={onRowContextMenu ? handleTouchEnd : undefined}
    >
      <DataGrid hideFooter
        autoHeight={autoHeight}
        rows={rows}
        columns={columnsWithHeader}
        loading={loading}
        density={density}
        columnHeaderHeight={campo ? (columnSearch?.open ? 79 : 34) : 32}
        rowHeight={rowHeight ?? (campo ? 40 : 36)}
        disableRowSelectionOnClick={!checkboxSelection}
        checkboxSelection={!!checkboxSelection}
        rowSelectionModel={rowSelectionModel}
        onRowSelectionModelChange={onRowSelectionModelChange}
        slots={resolvedSlots}
        slotProps={{ ...columnMenuSlotProps, ...slotProps } as DataGridProps<R>['slotProps']}
        rowCount={rowCount}
        paginationMode="server"
        paginationModel={paginationModel}
        sortingMode="server"
        sortModel={sortModel}
        onSortModelChange={onSortModelChange}
        pageSizeOptions={[25]}
        columnVisibilityModel={mergedVisibility}
        onColumnVisibilityModelChange={
          persistEnabled ? colPrefs.onColumnVisibilityModelChange : undefined
        }
        onColumnOrderChange={persistEnabled ? handleColumnOrderChange : undefined}
        onColumnWidthChange={persistEnabled ? handleColumnWidthChange : undefined}
        getRowId={getRowId}
        getRowClassName={(p) => {
          const cls: string[] = []
          const rowU = p.row as unknown
          if (isRecord(rowU)) {
            const delVal = rowU[String(deletedField)]
            if (delVal) cls.push('row-deleted')
          }
          if (zebra) cls.push(p.indexRelativeToCurrentPage % 2 === 0 ? 'row-even' : 'row-odd')
          const extra = getRowClassNameExtra?.(p.row)
          if (extra) cls.push(extra)
          return cls.join(' ')
        }}
        sx={mergedSx}
        onRowClick={(params) => {
          if (suppressNextRowClickRef.current) {
            suppressNextRowClickRef.current = false
            return
          }
          if (!onRowClick) return
          const n = Number(params.id)
          if (!Number.isNaN(n)) onRowClick(n)
        }}
        onRowDoubleClick={onRowOpen ? (params) => { const n = Number(params.id); if (!Number.isNaN(n)) onRowOpen(n) } : undefined}
        onCellKeyDown={onRowOpen ? (params, event) => {
          if (event.key !== 'Enter') return
          const n = Number(params.id)
          if (!Number.isNaN(n)) { event.preventDefault(); onRowOpen(n) }
        } : undefined}
      />
      {campo ? (
        <CampoFooter rowCount={rowCount} paginationModel={paginationModel} onPaginationModelChange={onPaginationModelChange} label={inferredFooterLabel} />
      ) : null}
      <Box sx={{ borderTop: '1px solid', borderColor: 'divider', display: campo ? 'none' : undefined }}>
        <GridPaginationFooter
          rowCount={rowCount}
          paginationModel={paginationModel}
          onPaginationModelChange={onPaginationModelChange}
          label={inferredFooterLabel}
        />
      </Box>
    </Box>
  )
}

/** Piè compatto "Campo sterile": "n di N" a sinistra, "‹ 1 di 3 ›" a destra. */
function CampoFooter({ rowCount, paginationModel, onPaginationModelChange, label }: {
  rowCount: number
  paginationModel: GridPaginationModel
  onPaginationModelChange: (m: GridPaginationModel) => void
  label: string
}) {
  const size = Math.max(1, paginationModel.pageSize || 25)
  const pages = Math.max(1, Math.ceil(rowCount / size))
  const page = paginationModel.page
  const from = rowCount ? page * size + 1 : 0
  const to = Math.min(rowCount, (page + 1) * size)
  const btn = { width: 26, height: 26, p: 0, color: 'text.secondary' }
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: '12px', py: 1, borderTop: '1px solid', borderColor: 'divider', fontSize: 12, color: 'text.secondary' }}>
      <Typography component="span" sx={{ fontSize: 12, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
        {pages > 1 ? `${from}–${to} di ${rowCount}` : rowCount} {label.toLowerCase()}
      </Typography>
      <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 0.5 }}>
        <IconButton size="small" aria-label="Pagina precedente" disabled={page <= 0} onClick={() => onPaginationModelChange({ ...paginationModel, page: page - 1 })} sx={btn}>
          <ChevronLeftIcon sx={{ fontSize: 18 }} />
        </IconButton>
        <Typography component="span" sx={{ fontSize: 12, color: 'text.secondary', fontVariantNumeric: 'tabular-nums', minWidth: 44, textAlign: 'center' }}>{page + 1} di {pages}</Typography>
        <IconButton size="small" aria-label="Pagina successiva" disabled={page >= pages - 1} onClick={() => onPaginationModelChange({ ...paginationModel, page: page + 1 })} sx={btn}>
          <ChevronRightIcon sx={{ fontSize: 18 }} />
        </IconButton>
      </Box>
    </Box>
  )
}
