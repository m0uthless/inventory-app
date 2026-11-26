import * as React from 'react'
import DeviceMaintenanceCard from './DeviceMaintenanceCard'
import { useNavigate } from 'react-router-dom'
import { Box, Button, ButtonBase, IconButton, ListItemIcon, Menu, MenuItem, Tooltip, Typography } from '@mui/material'
import { alpha } from '@mui/material/styles'
import { api } from '@shared/api/client'
import { apiErrorToFormFeedback } from '@shared/api/error'
import { useToast } from '@shared/ui/toast'
import { buildQuery } from '@shared/utils/nav'
import {
  BandChip, BandEditing, BandProp, CampoIcon, RecordEmpty, RecordField, RecordGrid, RecordModal, RecordNotes, RecordRow, RecordRows, RecordSection, RecordSelect, RecordValue,
  SectionCount, bandButtonSx, bandSolidSx, recordMono as mono, useList, useRecordDraft, useShownWhenReady,
} from '../../ui/campo'
import { useOpenRecord } from '../records/recordStack'
import { WhereBlock } from '../records/linked'
import { AuditFeedPanel } from '../customers/CustomerTabs'
import { VendorSwatch, useVendorColor } from '../siterepo/DeviceTree'
import AddressMap from '../../ui/AddressMap'
import { copyToClipboard } from '@shared/utils/clipboard'
import type { DeviceDetail, DeviceLookup } from './types'

/*
 * Finestra del device in Archie (spec 2026-11-21, «Device in Archie»): come l'inventario, i dati si leggono
 * come testo e «Modifica» nel ⋯ li trasforma in campi. Si modificano identità, vendor e dove si trova; i dati
 * del Portal (inventario, rete, WiFi, RIS/PACS, DoseSR) si vedono in sola lettura, senza segreti.
 */

type SiteOpt = { id: number; name: string; display_name?: string | null; address_line1?: string | null; postal_code?: string | null; city?: string | null; province?: string | null }
type ContractRow = { id: number; code: string; title: string; status_label?: string | null; end_date?: string | null }
type Draft = {
  site: string; type: string; status: string; manufacturer: string; model: string; serial_number: string
  vendor: string; reparto: string; room: string; location: string; note: string
}
const toDraft = (d: DeviceDetail): Draft => ({
  site: d.site ? String(d.site) : '', type: d.type ? String(d.type) : '', status: d.status ? String(d.status) : '',
  manufacturer: d.manufacturer ? String(d.manufacturer) : '', model: d.model ?? '', serial_number: d.serial_number ?? '',
  vendor: d.vendor ?? '', reparto: d.reparto ?? '', room: d.room ?? '', location: d.location ?? '', note: d.note ?? '',
})
const FK: (keyof Draft)[] = ['site', 'type', 'status', 'manufacturer']

export type DeviceDetailModalProps = {
  detail: DeviceDetail | null
  canChange: boolean
  canDelete: boolean
  canViewContracts: boolean
  /** Card «Manutenzione» (maintenance.view_maintenanceplan, modulo acceso). */
  canViewMaintenance?: boolean
  position?: string
  onPrev?: () => void
  onNext?: () => void
  onClose: () => void
  onSaved: () => void
  onDelete: () => void
  onRestore: () => void
}

export default function DeviceDetailModal(p: DeviceDetailModalProps) {
  return p.detail ? <DeviceWindow {...p} detail={p.detail} /> : null
}

function DeviceWindow(p: DeviceDetailModalProps & { detail: DeviceDetail }) {
  const d = p.detail
  const toast = useToast()
  const navigate = useNavigate()
  const deleted = Boolean(d.deleted_at)
  const canEdit = p.canChange && !deleted

  const sites = useList<SiteOpt>('/sites/', { customer: d.customer, page_size: 200, ordering: 'name' })
  const types = useList<DeviceLookup>('/device-types/', {})
  const statuses = useList<DeviceLookup>('/device-statuses/', {})
  const manufacturers = useList<DeviceLookup>('/device-manufacturers/', {})
  const vendors = useList<string>('/vendors/', {})
  const contracts = useList<ContractRow>('/contracts/', p.canViewContracts ? { device: d.id, page_size: 100, ordering: '-end_date' } : null)

  const [editing, setEditing] = React.useState(false)
  const { draft, changed, set, isDirty, reset } = useRecordDraft<Draft>(d, () => toDraft(d))
  const [busy, setBusy] = React.useState(false)
  const [menu, setMenu] = React.useState<HTMLElement | null>(null)
  const v = editing ? draft : toDraft(d)
  React.useEffect(() => { setMenu(null); setEditing(false) }, [d.id])

  const save = async () => {
    if (!draft.site || !draft.type || !draft.status) { toast.error('Sito, tipo e stato sono obbligatori.'); return }
    if (!draft.vendor) { toast.error('Scegli il vendor.'); return }
    setBusy(true)
    try {
      const value = (k: keyof Draft) => (FK.includes(k) ? (draft[k] ? Number(draft[k]) : null) : k === 'note' ? draft.note : draft[k].trim() || null)
      await api.patch(`/devices/${d.id}/`, Object.fromEntries(changed.map((k) => [k, value(k)])))
      toast.success('Device salvato.')
      setEditing(false)
      p.onSaved()
    } catch (e) { toast.error(apiErrorToFormFeedback(e).message) } finally { setBusy(false) }
  }
  const stopEditing = () => { reset(); setEditing(false) }
  // Stato al volo dalla testata; tipo e vendor si cambiano da «Modifica» nella card Identità.
  const quickStatus = async (val: string) => {
    if (editing) { set('status')(val); return }
    try { await api.patch(`/devices/${d.id}/`, { status: Number(val) }); toast.success('Stato aggiornato'); p.onSaved() } catch (e) { toast.error(apiErrorToFormFeedback(e).message) }
  }

  const blocked = () => { if (editing && changed.length) { toast.error('Salva o annulla le modifiche prima di aprire un altro record.'); return true } return false }
  const openRec = useOpenRecord(blocked, navigate)
  const shown = useShownWhenReady(Boolean(sites && types && statuses && manufacturers && vendors && contracts))

  const nameOf = (list: { id: number; name?: string | null; display_name?: string | null }[] | null, id: string, fallback?: string | null) =>
    list?.find((x) => String(x.id) === id)?.display_name || list?.find((x) => String(x.id) === id)?.name || fallback || ''
  const typeLabel = nameOf(types, v.type, d.type_name)
  const title = [typeLabel, v.model].filter(Boolean).join(' · ') || nameOf(manufacturers, v.manufacturer, d.manufacturer_name) || `Device #${d.id}`
  const vendorColor = useVendorColor(vendors ?? [])
  const vendorOptions = [...(vendors ?? []), ...(d.vendor && vendors && !vendors.includes(d.vendor) ? [d.vendor] : [])]

  const select = (label: string, k: keyof Draft, options: { value: string; label: string }[], fallback?: string | null) => (
    editing
      ? <Box data-testid={`rec-${k}`} sx={{ minWidth: 0 }}><RecordSelect label={label} value={draft[k]} onChange={set(k)} dirty={isDirty(k)} options={options} /></Box>
      : <RecordValue label={label}>{fallback || null}</RecordValue>
  )
  const text = (label: string, k: keyof Draft, opts: { monoText?: boolean; wide?: boolean } = {}) => (
    <RecordField editing={editing} label={label} value={v[k]} onChange={set(k)} dirty={isDirty(k)} mono={opts.monoText} wide={opts.wide} />
  )
  const copy = (value: string, what: string) => (
    <Tooltip title="Copia"><IconButton size="small" aria-label={`Copia ${what}`} onClick={() => { void copyToClipboard(value).then(() => toast.success('Copiato')) }}
      sx={{ width: 22, height: 22, ml: 0.5, color: 'archie.textFaint', '&:hover': { color: 'text.primary' } }}><CampoIcon name="copy" size={13} /></IconButton></Tooltip>
  )
  const copyable = (value: string | null | undefined, what: string) => (value ? <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center' }}>{value}{copy(value, what)}</Box> : null)

  const manufacturerName = nameOf(manufacturers, v.manufacturer, d.manufacturer_name)
  const site = sites?.find((s) => s.id === d.site)
  const siteAddress = site ? [site.address_line1, [site.postal_code, site.city].filter(Boolean).join(' '), site.province].filter((x) => x && String(x).trim()).join(', ') : ''
  const siteLabel = d.site_display_name || d.site_name || 'Sito'
  const services: [string, boolean | undefined][] = [['VLAN', d.vlan], ['WiFi', d.wifi], ['DoseSR', d.dose], ['RIS/PACS', d.rispacs]]

  return (
    <RecordModal open={shown} onClose={p.onClose} ariaLabel={`Device ${title}`} compact title={title}
      status={<>
        {deleted ? <BandChip>Nel cestino</BandChip> : null}
        {editing ? <BandEditing /> : null}
      </>}
      subtitle={<>
        {d.serial_number ? <><Box component="span" sx={{ ...mono, fontSize: 12 }}>S/N {d.serial_number}</Box> · </> : null}
        <BandLink onClick={() => openRec({ kind: 'customer', id: d.customer, label: d.customer_name || 'Cliente' })}>{d.customer_name || 'Cliente'}</BandLink>
        {d.site ? <> · <BandLink onClick={() => openRec({ kind: 'site', id: d.site!, label: siteLabel })}>{siteLabel}</BandLink></> : null}
        {d.reparto ? <> · {d.reparto}</> : null}
      </>}
      tags={<>
        <BandProp label="Stato" disabled={!canEdit} editable={editing} dirty={isDirty('status')}
          options={(statuses ?? []).map((s) => ({ value: String(s.id), label: s.name, selected: v.status === String(s.id) }))}
          onPick={(x) => void quickStatus(x)}>
          <b>{(statuses ?? []).find((s) => String(s.id) === v.status)?.name ?? d.status_name ?? 'senza stato'}</b>
        </BandProp>
        {d.type_name ? <BandProp label="Tipo">tipo <b>{d.type_name}</b></BandProp> : null}
        {v.vendor ? <BandProp label="Vendor"><VendorSwatch color={vendorColor(v.vendor)} />vendor <b>{v.vendor}</b></BandProp> : null}
      </>}
      position={p.position} onPrev={p.onPrev} onNext={p.onNext}
      actions={<>
        {deleted && p.canChange ? <Button variant="outlined" onClick={p.onRestore} startIcon={<CampoIcon name="restore" size={15} />} sx={{ ...bandButtonSx, ...bandSolidSx }}>Ripristina</Button> : null}
        {!deleted ? <Tooltip title="Altre azioni"><IconButton aria-label="Altre azioni" onClick={(e) => setMenu(e.currentTarget)} sx={{ color: 'rgb(255 255 255 / .85)', '&:hover': { bgcolor: 'rgb(255 255 255 / .14)' } }}><CampoIcon name="more" /></IconButton></Tooltip> : null}
        <Menu anchorEl={menu} open={Boolean(menu)} onClose={() => setMenu(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
          <MenuItem disabled={!canEdit || editing} onClick={() => { setMenu(null); setEditing(true) }}><ListItemIcon><CampoIcon name="columns" size={16} /></ListItemIcon>Modifica</MenuItem>
          <MenuItem disabled={!p.canDelete} onClick={() => { setMenu(null); p.onDelete() }} sx={{ color: 'error.main' }}><ListItemIcon sx={{ color: 'error.main' }}><CampoIcon name="trash" size={16} /></ListItemIcon>Elimina</MenuItem>
        </Menu>
      </>}
      editing={editing} dirtyCount={editing ? changed.length : 0} saving={busy} onSave={() => void save()} onDiscard={stopEditing}>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1fr) 340px' }, gap: 2, alignItems: 'start' }}>
        <Box sx={{ display: 'grid', gap: 2, minWidth: 0 }}>
          {editing ? (
            <RecordSection icon="info" title="Identità">
              <RecordGrid>
                {select('Vendor', 'vendor', vendorOptions.map((x) => ({ value: x, label: vendors?.includes(x) ? x : `${x} (non più nell'elenco)` })), d.vendor)}
                {select('Tipo', 'type', (types ?? []).map((t) => ({ value: String(t.id), label: t.name })), d.type_name)}
                {select('Produttore', 'manufacturer', [{ value: '', label: '—' }, ...(manufacturers ?? []).map((m) => ({ value: String(m.id), label: m.name }))], d.manufacturer_name)}
                {text('Modello', 'model')}
                {text('Numero seriale', 'serial_number', { monoText: true })}
                {select('Stato', 'status', (statuses ?? []).map((s) => ({ value: String(s.id), label: s.name })), d.status_name)}
                {select('Sito', 'site', (sites ?? []).map((s) => ({ value: String(s.id), label: s.display_name || s.name })), d.site_display_name || d.site_name)}
              </RecordGrid>
            </RecordSection>
          ) : (
            <RecordSection>
              {/* Targhetta: il device come lo riconosci sul posto */}
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr auto' }, gap: 2, alignItems: 'center', p: '14px 16px', mb: 2, borderRadius: '10px', border: '1px solid', borderColor: 'divider', bgcolor: 'archie.surface2' }}>
                <Box sx={{ minWidth: 0 }}>
                  <Typography sx={{ fontSize: 17, fontWeight: 650, letterSpacing: '-0.01em' }}>{[manufacturerName, d.model].filter(Boolean).join(' ') || typeLabel || `Device #${d.id}`}</Typography>
                  <Typography sx={{ mt: 0.25, fontSize: 12.5, color: 'text.secondary' }}>{[typeLabel, d.status_name].filter(Boolean).join(' · ')}</Typography>
                </Box>
                <Box sx={{ display: 'grid', gridTemplateColumns: 'auto auto', columnGap: 1.75, rowGap: 0.4, alignItems: 'center' }}>
                  <Typography component="span" sx={{ fontSize: 11.5, color: 'text.secondary' }}>Seriale</Typography>
                  <Box component="span" sx={{ ...mono, fontSize: 12.5, fontWeight: 500, color: d.serial_number ? 'text.primary' : 'text.disabled' }}>{copyable(d.serial_number, 'il seriale') ?? '—'}</Box>
                  <Typography component="span" sx={{ fontSize: 11.5, color: 'text.secondary' }}>Inventario</Typography>
                  <Box component="span" sx={{ ...mono, fontSize: 12.5, fontWeight: 500, color: d.inventario ? 'text.primary' : 'text.disabled' }}>{d.inventario || '—'}</Box>
                </Box>
              </Box>
              <RecordGrid>
                <RecordValue label="Vendor">{d.vendor ? <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}><VendorSwatch color={vendorColor(d.vendor)} />{d.vendor}</Box> : null}</RecordValue>
                <RecordValue label="Ultima modifica">{d.updated_at ? new Date(d.updated_at).toLocaleDateString('it-IT') : null}</RecordValue>
              </RecordGrid>
            </RecordSection>
          )}

          <RecordSection icon="cloud" title="Dal Portal" hint="Si modificano dal Portal.">
            <Box sx={{ display: 'grid', gap: 1.75 }}>
              <RecordGrid>
                {editing ? <RecordValue label="Numero di inventario" mono>{d.inventario || null}</RecordValue> : null}
                <RecordValue label="Indirizzo IP" mono>{copyable(d.ip, "l'IP")}</RecordValue>
                <RecordValue label="AE Title" mono>{copyable(d.aetitle, "l'AE Title")}</RecordValue>
              </RecordGrid>
              <Box role="list" aria-label="Servizi" sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                {services.map(([label, on]) => (
                  <Box key={label} role="listitem" aria-label={`${label}: ${on ? 'sì' : 'no'}`} sx={{
                    display: 'inline-flex', alignItems: 'center', gap: 0.75, height: 26, px: 1.25, borderRadius: '6px', fontSize: 12.5, fontWeight: 550,
                    ...(on ? { bgcolor: 'archie.field', color: 'text.primary', '& svg': { color: 'primary.main' } } : { border: '1px solid', borderColor: 'divider', color: 'text.secondary', '& svg': { color: 'archie.textFaint' } }),
                  }}>{on ? <CampoIcon name="check" size={14} bold /> : <Box component="span" aria-hidden sx={{ width: 10, height: '1.5px', bgcolor: 'currentColor', mx: '2px' }} />}{label}</Box>
                ))}
              </Box>
              {d.rispacs_links && d.rispacs_links.length ? (
                <Box>
                  {d.rispacs_links.map((l) => (
                    <Box key={l.id} sx={{ display: 'flex', alignItems: 'baseline', gap: 1.25, py: 0.9, borderBottom: '1px solid', borderColor: 'divider', '&:last-of-type': { borderBottom: 0, pb: 0 } }}>
                      <Typography sx={{ flex: 1, fontSize: 13, fontWeight: 550 }}>{l.rispacs_name || `RIS/PACS #${l.rispacs}`}</Typography>
                      <Box component="span" sx={{ ...mono, fontSize: 12, color: 'text.secondary' }}>{[l.rispacs_aetitle, [l.rispacs_ip, l.rispacs_port].filter(Boolean).join(':')].filter(Boolean).join(' · ')}</Box>
                    </Box>
                  ))}
                </Box>
              ) : null}
            </Box>
          </RecordSection>

          {p.canViewContracts ? (
            <RecordSection icon="receipt" title={<>Contratti<SectionCount n={contracts?.length ?? 0} /></>}>
              {contracts && contracts.length ? (
                <RecordRows>
                  {contracts.map((c) => (
                    <RecordRow key={c.id} lead={<CampoIcon name="file" size={18} />} title={c.title} sub={<Box component="span" sx={mono}>{c.code}</Box>}
                      end={c.status_label ?? undefined} onClick={() => { if (!blocked()) navigate(`/contracts${buildQuery({ open: c.id })}`) }} />
                  ))}
                </RecordRows>
              ) : <RecordEmpty>Nessun contratto copre questo device.</RecordEmpty>}
            </RecordSection>
          ) : null}
          {p.canViewMaintenance ? <DeviceMaintenanceCard deviceId={d.id} onLeave={blocked} /> : null}
        </Box>

        <Box component="aside" aria-label="Device" sx={{ display: 'grid', gap: 2, minWidth: 0 }}>
          {d.manufacturer_logo_url ? (
            <RecordSection sx={{ p: '18px' }}>
              {/* Fondo bianco anche in tema scuro: i loghi sono pensati per il chiaro. */}
              <Box sx={{ height: 64, borderRadius: '8px', bgcolor: '#fff', display: 'grid', placeItems: 'center', px: 3, py: 1.25, boxShadow: (t) => (t.palette.mode === 'dark' ? `inset 0 0 0 1px ${t.palette.divider}` : 'none') }}>
                <Box component="img" src={d.manufacturer_logo_url} alt={d.manufacturer_name || 'Logo del produttore'} sx={{ maxWidth: 220, maxHeight: '100%', objectFit: 'contain', display: 'block' }} />
              </Box>
            </RecordSection>
          ) : null}

          <RecordSection icon="pin" title="Dove si trova">
            {siteAddress ? (
              <Box sx={{ mb: 1.75 }}>
                <WhereBlock address={siteAddress} line1={[siteLabel, site?.address_line1].filter(Boolean).join(' · ')}
                  line2={[site?.postal_code, site?.city, site?.province ? `(${site.province})` : null].filter(Boolean).join(' ') || undefined}
                  map={<AddressMap address={siteAddress} height={170} zoom={15} quiet title={siteLabel} />} />
              </Box>
            ) : null}
            {editing ? (
              <Box sx={{ display: 'grid', gap: 1.5 }}>
                {text('Reparto', 'reparto')}
                {text('Stanza/Sala', 'room')}
                {text('Posizione', 'location')}
              </Box>
            ) : <PlacePath steps={[['Reparto', d.reparto], ['Stanza/Sala', d.room], ['Posizione', d.location]]} />}
          </RecordSection>

          <RecordSection icon="note" title="Note">
            {editing ? <RecordNotes value={draft.note} onChange={set('note')} dirty={isDirty('note')} placeholder="Note sul device" />
              : d.note ? <Typography sx={{ fontSize: 13, lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>{d.note}</Typography> : <RecordEmpty>Nessuna nota.</RecordEmpty>}
          </RecordSection>

          <RecordSection icon="history" title="Attività recente">
            <AuditFeedPanel appLabel="device" model="device" objectId={d.id} fields={DEVICE_FIELDS} noun="il device" limit={5} reloadKey={d} />
          </RecordSection>
        </Box>
      </Box>
    </RecordModal>
  )
}

/** Percorso dentro il sito: Reparto › Stanza/Sala › Posizione, con l'ultimo punto indicato evidenziato. */
function PlacePath({ steps }: { steps: [string, string | null | undefined][] }) {
  const last = steps.reduce((acc, [, val], i) => (val && val.trim() ? i : acc), -1)
  return (
    <Box component="ol" aria-label="Dove si trova nel sito" sx={{ listStyle: 'none', m: 0, p: 0, display: 'grid' }}>
      {steps.map(([label, val], i) => {
        const here = i === last
        return (
          <Box component="li" key={label} sx={{ display: 'grid', gridTemplateColumns: '18px 1fr', columnGap: 1.25, position: 'relative', pb: i < steps.length - 1 ? 1.25 : 0,
            '&::before': i < steps.length - 1 ? { content: '""', position: 'absolute', left: '8.5px', top: 18, bottom: -2, width: '1px', bgcolor: 'archie.borderStrong' } : undefined }}>
            <Box sx={{ width: 18, height: 18, display: 'grid', placeItems: 'center' }}>
              <Box sx={here
                ? { width: 9, height: 9, borderRadius: '50%', bgcolor: 'primary.main', boxShadow: (t) => `0 0 0 3px ${alpha(t.palette.primary.main, 0.22)}` }
                : { width: 7, height: 7, borderRadius: '50%', bgcolor: 'background.paper', boxShadow: (t) => `inset 0 0 0 1.5px ${t.palette.archie.borderStrong}` }} />
            </Box>
            <Typography component="span" sx={{ fontSize: 11.5, color: 'text.secondary', lineHeight: '18px' }}>{label}</Typography>
            <Typography component="span" sx={{ gridColumn: 2, fontSize: 13, fontWeight: val ? 550 : 400, color: val ? 'text.primary' : 'text.disabled' }}>{val || '—'}</Typography>
          </Box>
        )
      })}
    </Box>
  )
}

const DEVICE_FIELDS: Record<string, string> = {
  site: 'il sito', type: 'il tipo', status: 'lo stato', manufacturer: 'il produttore', model: 'il modello', serial_number: 'il seriale', vendor: 'il vendor',
  reparto: 'il reparto', room: 'la stanza', location: 'la posizione', note: 'le note', inventario: "l'inventario", ip: "l'IP", aetitle: "l'AE Title",
  vlan: 'la VLAN', wifi: 'il WiFi', dose: 'il DoseSR', rispacs: 'il RIS/PACS', customer: 'il cliente',
}

function BandLink({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <ButtonBase onClick={onClick} sx={{ font: 'inherit', color: '#fff', fontWeight: 600, verticalAlign: 'baseline', textDecoration: 'underline', textDecorationColor: 'rgb(255 255 255 / .4)', textUnderlineOffset: '3px', '&:hover': { textDecorationColor: '#fff' }, '&.Mui-focusVisible': { outline: '2px solid rgb(255 255 255 / .6)', borderRadius: '3px' } }}>{children}</ButtonBase>
  )
}
