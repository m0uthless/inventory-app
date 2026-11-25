import * as React from 'react'
import { Box, Button, Stack, Typography } from '@mui/material'
import type { GridColDef } from '@mui/x-data-grid'

import { api } from '@shared/api/client'
import { buildDrfListParams } from '@shared/api/drf'
import { itemActionPath, itemPath } from '@shared/api/apiPaths'
import { apiErrorToMessage } from '@shared/api/error'
import { useDrfList } from '@shared/hooks/useDrfList'
import { useServerGrid } from '@shared/hooks/useServerGrid'
import { useUrlStringParam } from '@shared/hooks/useUrlParam'
import EntityListCard from '@shared/ui/EntityListCard'
import type { MobileCardRenderFn } from '@shared/ui/MobileCardList'
import type { ColumnFilterConfig } from '@shared/ui/ServerDataGrid'
import { useToast } from '@shared/ui/toast'
import { useAuth } from '../auth/AuthProvider'
import { PERMS } from '../auth/perms'
import { CampoIcon, CustomerName, FilterOptionList, PageHead, TableBar, ViewAsideBreakdown, ViewTabs, headerFilterGridSx, type ActiveFilter } from '../ui/campo'
import { InventoryStatusBadge } from '../features/inventory/inventoryUi'
import { useVendorColor, VendorSwatch } from '../features/siterepo/DeviceTree'
import DeviceDetailModal from '../features/devices/DeviceDetailModal'
import DeviceDialog from '../features/devices/DeviceDialog'
import { deviceLabel, type DeviceDetail, type DeviceListItem } from '../features/devices/types'
import { TARGET_LABEL } from '../features/assets/groupLabels'

const PATH = '/devices/' as const

/** Viste della pagina MI (anteprima atv-base, proposta C) e il filtro del server per ciascuna. */
type DevView = 'all' | 'nop' | 'noc' | 'nopl'
const VIEW_PARAM: Record<DevView, Record<string, string>> = { all: {}, nop: { not_operational: 'true' }, noc: { no_contract: 'true' }, nopl: { no_plan: 'true' } }
type DevSummary = { total: number; not_operational: number; no_contract: number; no_plan: number; by_vendor: { vendor: string; count: number }[] }

/** Stato del device (nomi liberi del Portal) → segno e colore degli stati degli inventari. */
const statusKeyOf = (name?: string | null) => {
  const n = (name || '').toLowerCase()
  if (!n) return null
  if (n.includes('uso')) return 'in_use'
  if (n.includes('guast') || n.includes('ripar')) return 'repair'
  if (n.includes('manut')) return 'maintenance'
  if (n.includes('install')) return 'to_install'
  return 'retired'
}
const MONO = { fontFamily: '"Geist Mono", ui-monospace, monospace', fontSize: 12.5 } as const
const cell = (children: React.ReactNode) => <Box component="span" sx={{ display: 'flex', alignItems: 'center', height: '100%', minWidth: 0, overflow: 'hidden', whiteSpace: 'nowrap' }}>{typeof children === 'string' || children == null || children === '' ? <Box component="span" sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{children || '—'}</Box> : children}</Box>

/** Device seguiti da Biotron (vendor dell'elenco «Vendor»): spec 2026-11-21, «Device in Archie». */
export default function Devices() {
  const { me, hasPerm } = useAuth()
  const toast = useToast()
  const canAdd = hasPerm(PERMS.device.device.add)
  const canChange = hasPerm(PERMS.device.device.change)
  const canDelete = hasPerm(PERMS.device.device.delete)
  const canViewContracts = hasPerm(PERMS.contracts.contract.view)

  const grid = useServerGrid({
    defaultOrdering: 'customer__name',
    allowedOrderingFields: ['customer__name', 'site__name', 'type__name', 'manufacturer__name', 'model', 'serial_number', 'vendor', 'status__name', 'reparto', 'updated_at'],
  })
  const opts = React.useMemo(() => ({ patch: { page: 1 }, keepOpen: true }), [])
  const [vendor, setVendor] = useUrlStringParam('vendor')
  const [viewRaw, setViewRaw] = useUrlStringParam('vista')
  const view: DevView = (['nop', 'noc', 'nopl'] as string[]).includes(viewRaw) ? (viewRaw as DevView) : 'all'
  const [summary, setSummary] = React.useState<DevSummary | null>(null)
  const [vendors, setVendors] = React.useState<string[]>([])
  React.useEffect(() => { api.get<string[]>('/vendors/').then((r) => setVendors(Array.isArray(r.data) ? r.data : [])).catch(() => {}) }, [])

  const listParams = React.useMemo(() => buildDrfListParams({
    search: grid.search, ordering: grid.ordering, page0: grid.paginationModel.page, pageSize: grid.paginationModel.pageSize,
    includeDeleted: grid.includeDeleted, onlyDeleted: grid.onlyDeleted,
    extra: { ...(vendor ? { vendor } : {}), ...VIEW_PARAM[view] },
  }), [grid.search, grid.ordering, grid.paginationModel, grid.includeDeleted, grid.onlyDeleted, vendor, view])
  const { rows, rowCount, loading, reload } = useDrfList<DeviceListItem>(PATH, listParams, (e) => toast.error(apiErrorToMessage(e)))
  const vendorColor = useVendorColor(vendors)
  React.useEffect(() => {
    let alive = true
    api.get<DevSummary>(`${PATH}summary/`).then((r) => { if (alive) setSummary(r.data) }).catch(() => { if (alive) setSummary(null) })
    return () => { alive = false }
  }, [rows])

  // ── Dettaglio ──
  const [detail, setDetail] = React.useState<DeviceDetail | null>(null)
  const [tick, setTick] = React.useState(0)
  const openId = grid.openId
  React.useEffect(() => {
    if (!openId) { setDetail(null); return }
    let alive = true
    api.get<DeviceDetail>(itemPath(PATH, openId), { params: { include_deleted: 1 } })
      .then((r) => { if (alive) setDetail(r.data) })
      .catch((e) => { if (alive) toast.error(apiErrorToMessage(e)) })
    return () => { alive = false }
  }, [openId, tick, toast])
  const idx = detail ? rows.findIndex((r) => r.id === detail.id) : -1
  const [focusId, setFocusId] = React.useState<number | null>(null)
  const reloadAll = () => { reload(); setTick((t) => t + 1) }
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); toast.success(ok); reloadAll() } catch (e) { toast.error(apiErrorToMessage(e)) }
  }

  const [creating, setCreating] = React.useState(false)

  const activeFilters: ActiveFilter[] = vendor ? [{ key: 'vendor', label: 'Vendor', values: vendor }] : []
  const filterConfig: Record<string, ColumnFilterConfig> = {
    vendor: {
      value: vendor, label: 'Filtra vendor', onSet: (v) => setVendor(String(v), opts), onReset: () => setVendor('', opts),
      children: <FilterOptionList label="Vendor" single selected={vendor ? [vendor] : []} options={vendors.map((v) => ({ value: v, label: v }))} onChange={(v) => setVendor(v[0] ?? '', opts)} />,
    },
  }

  const columns: GridColDef<DeviceListItem>[] = [
    { field: 'type__name', headerName: TARGET_LABEL.device, flex: 1.2, minWidth: 220, valueGetter: (_v, r) => deviceLabel(r), renderCell: (p) => cell(<><Box component="span" sx={{ display: 'inline-flex', flex: 'none', mr: 1, color: 'text.secondary' }}><CampoIcon name="activity" size={16} /></Box><Box component="span" sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{[p.row.type_name, p.row.manufacturer_name, p.row.model].filter(Boolean).join(' · ') || `Device #${p.row.id}`}</Box></>) },
    { field: 'customer__name', headerName: 'Cliente', flex: 1, minWidth: 160, renderCell: (p) => cell(<CustomerName id={p.row.customer} name={p.row.customer_name} />) },
    { field: 'site__name', headerName: 'Sito', flex: 1, minWidth: 150, renderCell: (p) => cell(p.row.site_display_name || p.row.site_name) },
    { field: 'serial_number', headerName: 'Seriale', width: 140, renderCell: (p) => cell(<Box component="span" sx={MONO}>{p.row.serial_number}</Box>) },
    { field: 'vendor', headerName: 'Vendor', width: 150, renderCell: (p) => cell(p.row.vendor ? <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}><VendorSwatch color={vendorColor(p.row.vendor)} />{p.row.vendor}</Box> : null) },
    { field: 'reparto', headerName: 'Reparto', width: 140, renderCell: (p) => cell(p.row.reparto) },
    { field: 'status__name', headerName: 'Stato', width: 160, renderCell: (p) => cell(<InventoryStatusBadge statusKey={statusKeyOf(p.row.status_name)} label={p.row.status_name} />) },
  ]

  const mobileCard: MobileCardRenderFn<DeviceListItem> = ({ row, onOpen }) => (
    <Box onClick={() => onOpen(row.id)} sx={{ bgcolor: 'background.paper', border: '1px solid', borderColor: 'divider', borderRadius: '8px', p: 1.25, display: 'grid', gap: 0.5, cursor: 'pointer' }}>
      <Typography noWrap sx={{ fontWeight: 600, fontSize: 14 }}>{[row.type_name, row.manufacturer_name, row.model].filter(Boolean).join(' · ') || `Device #${row.id}`}</Typography>
      <Typography noWrap sx={{ fontSize: 12, color: 'text.secondary' }}>{[row.customer_name, row.site_display_name || row.site_name, row.vendor].filter(Boolean).join(' · ')}</Typography>
    </Box>
  )

  return (
    <Stack spacing={0} sx={{ height: '100%' }}>
      <PageHead title={TARGET_LABEL.device} primary={canAdd ? <Button variant="contained" startIcon={<CampoIcon name="plus" size={15} />} onClick={() => setCreating(true)}>Nuovo device</Button> : null} />
      <Typography sx={{ fontSize: 12.5, color: 'text.secondary', mt: -1, mb: 1.5 }}>
        I device seguiti da un vendor dell'elenco «Vendor». Gli altri device dei clienti col Portal si aggiungono assegnando il vendor dall'admin.
      </Typography>
      <Box sx={{ bgcolor: 'background.paper', border: '1px solid', borderColor: 'divider', borderRadius: '8px', overflow: 'hidden', display: 'flex', flexDirection: 'column', flex: 'none' }}>
        <ViewTabs value={view} onChange={(k) => setViewRaw(k === 'all' ? '' : k, opts)} numbers
          aside={summary ? <ViewAsideBreakdown label="Per vendor" items={summary.by_vendor.map((v) => ({ id: v.vendor, label: v.vendor, count: v.count }))} onPick={(v) => setVendor(vendor === v ? '' : v, opts)} /> : null}
          tabs={[
            { key: 'all', label: 'Tutti', icon: 'layers', count: summary?.total, ctx: 'device seguiti' },
            { key: 'nop', label: 'Non operativi', state: 'error', icon: 'warning', tone: 'alert', count: summary?.not_operational, ctx: 'stato diverso da «In uso»' },
            { key: 'noc', label: 'Senza contratto', state: 'warning', icon: 'refresh', count: summary?.no_contract, ctx: 'nessun contratto attivo',
              nudge: summary?.no_contract ? { label: 'collega', tone: 'warning' } : undefined },
            { key: 'nopl', label: 'Senza piano', state: 'neutral', icon: 'pencil', count: summary?.no_plan, ctx: 'nessuna manutenzione' },
          ]} />
        <EntityListCard
          sx={{ border: 0, borderRadius: 0 }}
          flush
          mobileCard={mobileCard}
          header={<TableBar filters={activeFilters} onRemoveFilter={() => setVendor('', opts)} onClearFilters={() => setVendor('', opts)} q={grid.q} onQChange={grid.setQ} searchPlaceholder="Cerca modello, seriale, cliente, sito, reparto…" />}
          toolbar={{ compact: true, q: grid.q, onQChange: grid.setQ, searchLabel: 'Cerca device…' }}
          grid={{
            pageKey: 'devices',
            autoHeight: true,
            username: me?.username,
            filterConfig,
            emptyState: grid.search.trim() || vendor
              ? { title: 'Nessun risultato', subtitle: 'Prova a cambiare ricerca o filtri.' }
              : { title: 'Nessun device', subtitle: 'Crea un device o assegna il vendor a quelli del Portal dall\'admin.' },
            rows,
            columns,
            loading,
            rowCount,
            paginationModel: grid.paginationModel,
            onPaginationModelChange: grid.onPaginationModelChange,
            sortModel: grid.sortModel,
            onSortModelChange: grid.onSortModelChange,
            onRowClick: setFocusId,
            onRowOpen: (id) => { setFocusId(id); grid.setOpenId(id) },
            getRowClassName: (row) => ((openId ?? focusId) === row.id ? 'Mui-selected' : undefined),
            sx: { ...headerFilterGridSx, cursor: 'pointer' },
          }}
        />
      </Box>

      {openId && detail ? (
        <DeviceDetailModal detail={detail} canChange={canChange} canDelete={canDelete} canViewContracts={canViewContracts} canViewMaintenance={hasPerm(PERMS.maintenance.plan.view)}
          position={idx >= 0 ? `${idx + 1} di ${rows.length}` : undefined}
          onPrev={idx > 0 ? () => grid.setOpenId(rows[idx - 1].id) : undefined}
          onNext={idx >= 0 && idx < rows.length - 1 ? () => grid.setOpenId(rows[idx + 1].id) : undefined}
          onClose={() => grid.setOpenId(null)}
          onSaved={reloadAll}
          onDelete={() => void act(() => api.delete(itemPath(PATH, detail.id)), 'Device spostato nel cestino.').then(() => grid.setOpenId(null))}
          onRestore={() => void act(() => api.post(itemActionPath(PATH, detail.id, 'restore')), 'Device ripristinato.')}
        />
      ) : null}
      <DeviceDialog open={creating} onClose={() => setCreating(false)}
        onSaved={(d) => { setCreating(false); reloadAll(); grid.setOpenId(d.id) }} />
    </Stack>
  )
}
