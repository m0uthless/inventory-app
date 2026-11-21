import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { Box, Button, ButtonBase, IconButton, ListItemIcon, Menu, MenuItem, Tooltip, Typography } from '@mui/material'
import { api } from '@shared/api/client'
import { apiErrorToFormFeedback } from '@shared/api/error'
import { useToast } from '@shared/ui/toast'
import { buildQuery } from '@shared/utils/nav'
import {
  BandChip, BandEditing, CampoIcon, RecordEmpty, RecordField, RecordGrid, RecordModal, RecordNotes, RecordRow, RecordRows, RecordSection, RecordSelect, RecordValue,
  SectionCount, bandButtonSx, bandSolidSx, recordMono as mono, useList, useRecordDraft, useShownWhenReady,
} from '../../ui/campo'
import { useOpenRecord } from '../records/recordStack'
import type { DeviceDetail, DeviceLookup } from './types'

/*
 * Finestra del device in Archie (spec 2026-11-21, «Device in Archie»): come l'inventario, i dati si leggono
 * come testo e «Modifica» nel ⋯ li trasforma in campi. Si modificano identità, vendor e dove si trova; i dati
 * del Portal (inventario, rete, WiFi, RIS/PACS, DoseSR) si vedono in sola lettura, senza segreti.
 */

type SiteOpt = { id: number; name: string; display_name?: string | null }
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
const yesNo = (b?: boolean) => (b ? 'Sì' : 'No')

export type DeviceDetailModalProps = {
  detail: DeviceDetail | null
  canChange: boolean
  canDelete: boolean
  canViewContracts: boolean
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

  const blocked = () => { if (editing && changed.length) { toast.error('Salva o annulla le modifiche prima di aprire un altro record.'); return true } return false }
  const openRec = useOpenRecord(blocked, navigate)
  const shown = useShownWhenReady(Boolean(sites && types && statuses && manufacturers && vendors && contracts))

  const nameOf = (list: { id: number; name?: string | null; display_name?: string | null }[] | null, id: string, fallback?: string | null) =>
    list?.find((x) => String(x.id) === id)?.display_name || list?.find((x) => String(x.id) === id)?.name || fallback || ''
  const typeLabel = nameOf(types, v.type, d.type_name)
  const title = [typeLabel, nameOf(manufacturers, v.manufacturer, d.manufacturer_name), v.model].filter(Boolean).join(' · ') || `Device #${d.id}`
  const vendorOptions = [...(vendors ?? []), ...(d.vendor && vendors && !vendors.includes(d.vendor) ? [d.vendor] : [])]

  const select = (label: string, k: keyof Draft, options: { value: string; label: string }[], fallback?: string | null) => (
    editing
      ? <Box data-testid={`rec-${k}`} sx={{ minWidth: 0 }}><RecordSelect label={label} value={draft[k]} onChange={set(k)} dirty={isDirty(k)} options={options} /></Box>
      : <RecordValue label={label}>{fallback || null}</RecordValue>
  )
  const text = (label: string, k: keyof Draft, opts: { monoText?: boolean; wide?: boolean } = {}) => (
    <RecordField editing={editing} label={label} value={v[k]} onChange={set(k)} dirty={isDirty(k)} mono={opts.monoText} wide={opts.wide} />
  )

  return (
    <RecordModal open={shown} onClose={p.onClose} ariaLabel={`Device ${title}`} compact title={title}
      status={<>
        {v.vendor ? <BandChip>{v.vendor}</BandChip> : null}
        {d.status_name ? <BandChip>{nameOf(statuses, v.status, d.status_name)}</BandChip> : null}
        {deleted ? <BandChip>Nel cestino</BandChip> : null}
        {editing ? <BandEditing /> : null}
      </>}
      subtitle={<>
        {d.serial_number ? <><Box component="span" sx={{ ...mono, fontSize: 12 }}>S/N {d.serial_number}</Box> · </> : null}
        <BandLink onClick={() => openRec({ kind: 'customer', id: d.customer, label: d.customer_name || 'Cliente' })}>{d.customer_name || 'Cliente'}</BandLink>
        {d.site ? <> · <BandLink onClick={() => openRec({ kind: 'site', id: d.site!, label: d.site_display_name || d.site_name || 'Sito' })}>{d.site_display_name || d.site_name || 'Sito'}</BandLink></> : null}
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

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1fr) 320px' }, gap: 2, alignItems: 'start' }}>
        <Box sx={{ display: 'grid', gap: 2, minWidth: 0 }}>
          <RecordSection title="Identità">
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

          <RecordSection title="Dal Portal" hint="Si modificano dal Portal.">
            <RecordGrid>
              <RecordValue label="Numero di inventario" mono>{d.inventario || null}</RecordValue>
              <RecordValue label="Indirizzo IP" mono>{d.ip || null}</RecordValue>
              <RecordValue label="AE Title" mono>{d.aetitle || null}</RecordValue>
              <RecordValue label="VLAN">{yesNo(d.vlan)}</RecordValue>
              <RecordValue label="WiFi">{yesNo(d.wifi)}</RecordValue>
              <RecordValue label="DoseSR">{yesNo(d.dose)}</RecordValue>
              <RecordValue label="RIS/PACS" wide>
                {d.rispacs_links && d.rispacs_links.length
                  ? d.rispacs_links.map((l) => l.rispacs_name).filter(Boolean).join(', ')
                  : d.rispacs ? 'Sì' : 'No'}
              </RecordValue>
            </RecordGrid>
          </RecordSection>

          {p.canViewContracts ? (
            <RecordSection title={<>Contratti<SectionCount n={contracts?.length ?? 0} /></>}>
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
        </Box>

        <Box sx={{ display: 'grid', gap: 2, minWidth: 0 }}>
          <RecordSection title="Dove si trova">
            <Box sx={{ display: 'grid', gap: 1.5 }}>
              {text('Reparto', 'reparto')}
              {text('Stanza/Sala', 'room')}
              {text('Posizione', 'location')}
            </Box>
          </RecordSection>
          <RecordSection title="Note">
            {editing ? <RecordNotes value={draft.note} onChange={set('note')} dirty={isDirty('note')} placeholder="Note sul device" />
              : d.note ? <Typography sx={{ fontSize: 13, lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>{d.note}</Typography> : <RecordEmpty>Nessuna nota.</RecordEmpty>}
          </RecordSection>
        </Box>
      </Box>
    </RecordModal>
  )
}

function BandLink({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <ButtonBase onClick={onClick} sx={{ font: 'inherit', color: '#fff', fontWeight: 600, verticalAlign: 'baseline', textDecoration: 'underline', textDecorationColor: 'rgb(255 255 255 / .4)', textUnderlineOffset: '3px', '&:hover': { textDecorationColor: '#fff' }, '&.Mui-focusVisible': { outline: '2px solid rgb(255 255 255 / .6)', borderRadius: '3px' } }}>{children}</ButtonBase>
  )
}
