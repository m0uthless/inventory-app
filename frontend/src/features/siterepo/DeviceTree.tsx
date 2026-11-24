/* eslint-disable react-refresh/only-export-components */
import * as React from 'react'
import { Box, ButtonBase, IconButton, Tooltip, Typography } from '@mui/material'
import type { Theme } from '@mui/material/styles'
import { CampoIcon } from '../../ui/campo'
import { mono } from '../../ui/campo/ListRows'
import { useStatusTokens } from '../../theme/AppThemeProvider'
import type { DeviceListItem } from '../devices/types'
import type { DeviceCustomerGroup, DeviceSite } from './deviceRepo'
import { Chevron, countSx, focusInset, Highlight, NameCell } from './RepoTree'
import type { RepoCustomer } from './types'
import { TARGET_LABEL } from '../assets/groupLabels'

/*
 * Site Repository in modalità Device (anteprima design-previews/srd-base.html): sotto ogni sito i device
 * seguiti (vendor dell'elenco «Vendor»), a sinistra i device per vendor del territorio.
 */

const VENDOR_SLOTS = [4, 2, 3, 0, 8, 5]
/** Colore di riconoscimento del vendor: per posizione nell'elenco «Vendor» (un dato, non uno stato). */
export function useVendorColor(vendors: string[]) {
  const palette = useStatusTokens().clientChipPalette
  return React.useCallback((v: string) => {
    const i = vendors.indexOf(v)
    return (palette[VENDOR_SLOTS[(i < 0 ? 0 : i) % VENDOR_SLOTS.length]] ?? palette[0]).color
  }, [palette, vendors])
}

export function VendorSwatch({ color }: { color: string }) {
  return <Box component="span" aria-hidden sx={{ width: 8, height: 8, borderRadius: '2px', bgcolor: color, flex: 'none' }} />
}

const devCols = {
  display: 'grid', alignItems: 'center', gap: 1.25,
  gridTemplateColumns: '20px minmax(0,1.5fr) minmax(0,.9fr) 132px minmax(0,1fr) 120px',
  '@media (max-width: 760px)': { gridTemplateColumns: '20px minmax(0,1fr) auto', '& > :nth-of-type(3), & > :nth-of-type(4), & > :nth-of-type(5)': { display: 'none' } },
} as const

export function DeviceHead() {
  return (
    <Box aria-hidden sx={{ ...devCols, height: 30, px: 1.5, fontSize: 11, fontWeight: 550, color: 'text.secondary', bgcolor: 'archie.surface2', borderBottom: '1px solid', borderColor: 'divider', '@media (max-width: 760px)': { display: 'none' } }}>
      <span /><span>{TARGET_LABEL.device}</span><span>Seriale</span><span>Vendor</span><span>Reparto</span><span>Stato</span>
    </Box>
  )
}

export function DeviceRow({ d, q, sub, selected, vendorColor, onOpen }: {
  d: DeviceListItem; q?: string; sub?: React.ReactNode; selected: boolean; vendorColor: (v: string) => string; onOpen: (d: DeviceListItem) => void
}) {
  const title = [d.manufacturer_name, d.model].filter(Boolean).join(' ') || d.type_name || `Device #${d.id}`
  return (
    <ButtonBase onClick={() => onOpen(d)} aria-current={selected || undefined}
      sx={[devCols, {
        width: '100%', minHeight: 44, px: 1.5, py: 0.75, borderBottom: '1px solid', borderColor: 'divider', bgcolor: 'background.paper', textAlign: 'left',
        '&:last-of-type': { borderBottom: 0 }, '&:hover': { bgcolor: 'archie.surface2' },
        ...(selected && { bgcolor: 'archie.field', '&:hover': { bgcolor: 'archie.field' }, boxShadow: (t: Theme) => `inset 1px 0 0 ${t.palette.archie.fieldLine}` }),
      }, focusInset]}>
      <Box component="span" sx={{ display: 'grid', placeItems: 'center', color: 'text.secondary' }}><CampoIcon name="activity" size={16} /></Box>
      <NameCell title={<Highlight text={title} q={q} />} sub={sub ?? ([d.type_name, d.room].filter(Boolean).join(' · ') || undefined)} />
      <Box component="span" sx={{ ...mono, fontSize: 12, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {d.serial_number ? <Highlight text={d.serial_number} q={q} /> : <Box component="span" sx={{ color: 'text.disabled' }}>—</Box>}
      </Box>
      <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, fontSize: 12.5, minWidth: 0 }}><VendorSwatch color={vendorColor(d.vendor)} />{d.vendor}</Box>
      <Box component="span" sx={{ fontSize: 12.5, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.reparto ? <Highlight text={d.reparto} q={q} /> : <Box component="span" sx={{ color: 'text.disabled' }}>—</Box>}</Box>
      <Box component="span" sx={{ fontSize: 12.5, color: 'text.secondary' }}>{d.status_name || '—'}</Box>
    </ButtonBase>
  )
}

const actBtn = { width: 30, height: 30, borderRadius: '6px', color: 'primary.main', border: '1px solid transparent', '&:hover': { bgcolor: 'archie.surface2', borderColor: 'divider' } } as const
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export function DeviceCustomerBlock({ c, group, open, onToggle, openSites, onToggleSite, selectedId, vendorColor, onOpenDevice, onOpenCustomer }: {
  c: RepoCustomer
  group: DeviceCustomerGroup
  open: boolean
  onToggle: () => void
  openSites: Set<number>
  onToggleSite: (id: number) => void
  selectedId: number | null
  vendorColor: (v: string) => string
  onOpenDevice: (d: DeviceListItem) => void
  onOpenCustomer: (c: RepoCustomer) => void
}) {
  const name = c.display_name || c.name
  return (
    <Box sx={{ border: '1px solid', borderColor: open ? 'archie.borderStrong' : 'divider', borderRadius: '8px', bgcolor: 'background.paper', overflow: 'hidden' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minHeight: 56, py: 0.75, pl: 1, pr: 1.5, ...(open && { bgcolor: 'archie.neutralBg', borderBottom: '1px solid', borderColor: 'divider' }) }}>
        <ButtonBase onClick={onToggle} aria-expanded={open} sx={[{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 1.25, justifyContent: 'flex-start', borderRadius: '6px', py: 0.5 }, focusInset]}>
          <Chevron open={open} />
          <Box component="span" sx={{ width: 20, height: 20, flex: 'none', display: 'grid', placeItems: 'center', color: 'primary.main' }}><CampoIcon name="building" size={17} /></Box>
          <NameCell title={name} titleSx={open ? { fontWeight: 650, color: 'text.primary' } : undefined}
            sub={c.primary_contact_name || <Box component="span" sx={{ color: 'warning.main', fontWeight: 550 }}>Nessun contatto</Box>} />
        </ButtonBase>
        <Box component="span" sx={{ ...countSx, '@media (max-width: 760px)': { display: 'none' } }}>{plural(group.sites.length, 'sito', 'siti')} · {plural(group.count, 'device', 'device')}</Box>
        <Box sx={{ display: 'inline-flex', gap: '2px', flex: 'none' }}>
          {c.primary_contact_phone ? (
            <Tooltip title={`Chiama ${c.primary_contact_name || 'il contatto'} · ${c.primary_contact_phone}`}>
              <IconButton component="a" href={`tel:${c.primary_contact_phone.replace(/\s+/g, '')}`} aria-label={`Chiama ${c.primary_contact_name || 'il contatto principale'}`} sx={actBtn}><CampoIcon name="phone" size={15} bold /></IconButton>
            </Tooltip>
          ) : null}
          <Tooltip title="Scheda cliente"><IconButton aria-label={`Scheda di ${name}`} onClick={() => onOpenCustomer(c)} sx={actBtn}><CampoIcon name="building" size={15} /></IconButton></Tooltip>
        </Box>
      </Box>
      {open ? group.sites.map((s) => (
        <DeviceSiteBlock key={s.id} s={s} open={openSites.has(s.id)} onToggle={() => onToggleSite(s.id)} selectedId={selectedId} vendorColor={vendorColor} onOpenDevice={onOpenDevice} />
      )) : null}
    </Box>
  )
}

function DeviceSiteBlock({ s, open, onToggle, selectedId, vendorColor, onOpenDevice }: {
  s: DeviceSite; open: boolean; onToggle: () => void; selectedId: number | null; vendorColor: (v: string) => string; onOpenDevice: (d: DeviceListItem) => void
}) {
  const noSite = s.id < 0
  return (
    <Box sx={{ borderBottom: '1px solid', borderColor: 'divider', '&:last-of-type': { borderBottom: 0 } }}>
      <ButtonBase onClick={onToggle} aria-expanded={open}
        sx={[{
          width: '100%', display: 'flex', alignItems: 'center', gap: 1.25, minHeight: 48, py: 0.75, pl: 1, pr: 1.5, justifyContent: 'flex-start',
          '&:hover': { bgcolor: open ? 'info.light' : 'archie.surface2' }, ...(open && { bgcolor: 'info.light', borderBottom: '1px solid', borderColor: 'divider' }),
        }, focusInset]}>
        <Chevron open={open} color={open ? 'info.main' : undefined} />
        <Box component="span" sx={{ width: 20, height: 20, flex: 'none', display: 'grid', placeItems: 'center', color: open ? 'info.main' : 'text.disabled' }}><CampoIcon name="pin" size={17} /></Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <NameCell title={noSite ? <i>Senza sito</i> : s.name} titleSx={open ? { color: 'info.main' } : undefined} />
        </Box>
        <Box component="span" sx={countSx}>{plural(s.devices.length, 'device', 'device')}</Box>
      </ButtonBase>
      {open ? (
        <Box>
          <DeviceHead />
          {s.devices.map((d) => <DeviceRow key={d.id} d={d} selected={d.id === selectedId} vendorColor={vendorColor} onOpen={onOpenDevice} />)}
        </Box>
      ) : null}
    </Box>
  )
}

/** Riquadro a sinistra: device per vendor del territorio; un clic filtra elenco e mappa. */
export function VendorPanel({ title, counts, vendor, vendorColor, onPick }: {
  title: React.ReactNode; counts: [string, number][]; vendor: string | null; vendorColor: (v: string) => string; onPick: (v: string | null) => void
}) {
  const max = Math.max(1, ...counts.map(([, n]) => n))
  const total = counts.reduce((n, [, x]) => n + x, 0)
  return (
    <Box sx={{ display: 'grid', gap: '2px', borderTop: '1px solid', borderColor: 'divider', pt: 0.5 }}>
      <Typography component="h2" sx={{ fontSize: 11, fontWeight: 600, color: 'text.disabled', display: 'flex', alignItems: 'center', gap: 0.75, p: '8px 4px 2px' }}>
        {title} <Box component="span" sx={{ fontSize: 11, fontWeight: 600, color: 'text.secondary', bgcolor: 'archie.neutralBg', borderRadius: '5px', px: 0.75, lineHeight: '18px', fontVariantNumeric: 'tabular-nums' }}>{total}</Box>
      </Typography>
      {counts.map(([v, n]) => {
        const on = vendor === v
        return (
          <ButtonBase key={v} disabled={!n} aria-pressed={on} onClick={() => onPick(on ? null : v)}
            sx={[{
              display: 'grid', gridTemplateColumns: '10px minmax(0,1fr) auto', columnGap: 1, rowGap: 0.75, alignItems: 'center', px: 1, py: 0.875,
              borderRadius: '6px', textAlign: 'left', fontSize: 13, '&:hover': { bgcolor: 'archie.surface2' }, '&.Mui-disabled': { color: 'text.disabled' },
              ...(on && { bgcolor: 'archie.field', fontWeight: 600, '&:hover': { bgcolor: 'archie.field' } }),
            }, focusInset]}>
            <VendorSwatch color={vendorColor(v)} />
            <span>{v}</span>
            <Box component="span" sx={{ fontVariantNumeric: 'tabular-nums', color: 'text.secondary' }}>{n}</Box>
            <Box aria-hidden sx={{ gridColumn: '2 / 4', height: 4, borderRadius: '2px', bgcolor: 'archie.neutralBg', overflow: 'hidden' }}>
              <Box sx={{ width: `${Math.round((100 * n) / max)}%`, height: '100%', bgcolor: 'primary.main', opacity: 0.55 }} />
            </Box>
          </ButtonBase>
        )
      })}
      <Typography sx={{ m: 0.5, fontSize: 12, color: 'text.secondary' }}>
        {vendor ? `Mostri solo i device ${vendor}. Un altro clic toglie il filtro.` : 'Un clic su un vendor filtra elenco e mappa.'}
      </Typography>
    </Box>
  )
}
