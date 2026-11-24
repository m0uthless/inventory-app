import * as React from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Box, Button, ButtonBase, CircularProgress, InputBase, Skeleton, Typography } from '@mui/material'
import EditIcon from '@mui/icons-material/Edit'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined'
import ConfirmationNumberOutlinedIcon from '@mui/icons-material/ConfirmationNumberOutlined'
import GridOnOutlinedIcon from '@mui/icons-material/GridOnOutlined'
import VpnLockIcon from '@mui/icons-material/VpnLock'
import { api } from '@shared/api/client'
import { apiErrorToMessage } from '@shared/api/error'
import { useToast } from '@shared/ui/toast'
import { copyToClipboard } from '@shared/utils/clipboard'
import { buildQuery } from '@shared/utils/nav'
import ConfirmDeleteDialog from '@shared/ui/ConfirmDeleteDialog'
import RowContextMenu, { type RowContextMenuItem } from '@shared/ui/RowContextMenu'
import { useMtTarget } from '../features/maintenance/mtTarget'
import { useAuth } from '../auth/AuthProvider'
import { PERMS } from '../auth/perms'
import { useOwnPageHeader } from '../layout/PageHeaderContext'
import { CampoIcon } from '../ui/campo'
import { resolveItalianProvince } from '../data/italianProvinces'
import type { RegionId } from '../data/italianRegions'
import VpnModal from '../features/customers/VpnModal'
import InventoryDetailModal, { type InventoryModalDetail as InventoryCardDetail } from '../features/inventory/InventoryDetailModal'
import RecordStackHost from '../features/records/RecordStackHost'
import { AssetTypeIcon } from '../features/inventory/inventoryUi'
import { PROVINCE_NAME, REGION_NAME, RepoMap, regionOf } from '../features/siterepo/RepoMap'
import { AssetHead, AssetRow, Chevron, CustomerBlock, focusInset, Highlight, NameCell, numSx, PrioMark } from '../features/siterepo/RepoTree'
import type { RepoAsset, RepoCustomer, RepoCustomerContent, RepoSite } from '../features/siterepo/types'
import DeviceDetailModal from '../features/devices/DeviceDetailModal'
import type { DeviceDetail, DeviceListItem } from '../features/devices/types'
import { groupDevicesByCustomer, matchDevice, vendorCounts } from '../features/siterepo/deviceRepo'
import { DeviceCustomerBlock, DeviceHead, DeviceRow, VendorPanel, useVendorColor } from '../features/siterepo/DeviceTree'
import { TARGET_LABEL } from '../features/assets/groupLabels'

// ─── Dati ────────────────────────────────────────────────────────────────────

type Page<T> = { results?: T[]; next?: string | null }
/** Tutte le pagine di una lista (il backend ne restituisce al massimo 200 alla volta). */
async function fetchAll<T>(url: string, params: Record<string, unknown>, cap = 2000): Promise<T[]> {
  const out: T[] = []
  for (let page = 1; out.length < cap; page++) {
    const r = await api.get<Page<T>>(url, { params: { ...params, page, page_size: 200 } })
    out.push(...(r.data.results ?? []))
    if (!r.data.next) break
  }
  return out
}

const provKey = (c: RepoCustomer) => resolveItalianProvince(c.province)?.sigla ?? ''
const PRIO_ORDER: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1 }
type Lookup = { id: number; label: string; key?: string }
type MenuState =
  | { kind: 'asset'; row: RepoAsset; x: number; y: number }
  | { kind: 'site'; row: RepoSite; x: number; y: number }
  | { kind: 'customer'; row: RepoCustomer; x: number; y: number }

const panelSx = { border: '1px solid', borderColor: 'divider', borderRadius: '10px', bgcolor: 'background.paper' } as const
const provCols = { display: 'grid', alignItems: 'center', gap: 1.5, gridTemplateColumns: '20px minmax(0,1fr) 70px 56px 60px 76px', '@media (max-width: 760px)': { gridTemplateColumns: '20px minmax(0,1fr) 50px 56px', '& > :nth-of-type(4), & > :nth-of-type(6)': { display: 'none' } } } as const
const provColsDev = { display: 'grid', alignItems: 'center', gap: 1.5, gridTemplateColumns: '20px minmax(0,1fr) 70px 56px 76px', '@media (max-width: 760px)': { gridTemplateColumns: '20px minmax(0,1fr) 50px 56px', '& > :nth-of-type(4)': { display: 'none' } } } as const
type RepoMode = 'it' | 'dev'
const groupTitleSx = { fontSize: 11, fontWeight: 600, color: 'text.disabled', display: 'flex', alignItems: 'center', gap: 0.75 } as const
const cntSx = { fontSize: 11, fontWeight: 600, color: 'text.secondary', bgcolor: 'archie.neutralBg', borderRadius: '5px', px: 0.75, lineHeight: '18px', fontVariantNumeric: 'tabular-nums' } as const

// ─── Pagina ──────────────────────────────────────────────────────────────────

export default function SiteRepository() {
  useOwnPageHeader()
  const { hasPerm } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const location = useLocation()

  const canViewSecrets = hasPerm(PERMS.inventory.inventory.view_secrets)
  const canChange = hasPerm(PERMS.inventory.inventory.change)
  const canDelete = hasPerm(PERMS.inventory.inventory.delete)
  const canAddIssue = hasPerm(PERMS.issues.issue.add)
  const canViewCustomer = hasPerm(PERMS.crm.customer.view)
  const canChangeCustomer = hasPerm(PERMS.crm.customer.change)
  const canDeleteCustomer = hasPerm(PERMS.crm.customer.delete)
  const canViewSite = hasPerm(PERMS.crm.site.view)
  const canChangeSite = hasPerm(PERMS.crm.site.change)
  const canDeleteSite = hasPerm(PERMS.crm.site.delete)
  const returnTo = location.pathname + location.search

  // ── IT Asset o Device (mai insieme): si parte sempre dal lato predefinito dell'utente
  //    (o da ?lato=), il cambio vale per la visita (spec 2026-11-23) ──
  const canViewDevices = hasPerm(PERMS.device.device.view)
  // Stessa regola della Manutenzione: ?lato= (seguito anche a pagina aperta, tolto al cambio a mano),
  // altrimenti il predefinito dell'utente; senza permesso sui device resta IT Asset.
  const [side, setSide] = useMtTarget()
  const mode: RepoMode = canViewDevices && side === 'device' ? 'dev' : 'it'
  const dev = mode === 'dev'
  const setMode = (m: RepoMode) => {
    setSide(m === 'dev' ? 'device' : 'inventory')
    setOpenProv(new Set()); setOpenCust(new Set()); setOpenSite(new Set()); setVendor(null); setQ('')
  }

  // ── Clienti (tutti: i conteggi per provincia nascono da qui) ──
  const [customers, setCustomers] = React.useState<RepoCustomer[] | null>(null)
  const [reloadKey, setReloadKey] = React.useState(0)
  React.useEffect(() => {
    let alive = true
    fetchAll<RepoCustomer>('/customers/', { ordering: 'name' })
      .then((rows) => { if (alive) setCustomers(rows) })
      .catch((e) => { if (alive) { setCustomers([]); toast.error(apiErrorToMessage(e)) } })
    return () => { alive = false }
  }, [reloadKey, toast])

  const [statuses, setStatuses] = React.useState<Lookup[]>([])
  const [types, setTypes] = React.useState<Lookup[]>([])
  React.useEffect(() => {
    const list = <T,>(d: T[] | Page<T>) => (Array.isArray(d) ? d : d.results ?? [])
    Promise.all([api.get('/inventory-statuses/'), api.get('/inventory-types/')])
      .then(([s, t]) => { setStatuses(list<Lookup>(s.data)); setTypes(list<Lookup>(t.data)) }).catch(() => {})
  }, [])

  // ── Device seguiti (modalità Device) ──
  const [devices, setDevices] = React.useState<DeviceListItem[] | null>(null)
  const [vendors, setVendors] = React.useState<string[]>([])
  const [vendor, setVendor] = React.useState<string | null>(null)
  const [devReload, setDevReload] = React.useState(0)
  React.useEffect(() => {
    if (!dev) return
    let alive = true
    fetchAll<DeviceListItem>('/devices/', { ordering: 'customer__name' })
      .then((rows) => { if (alive) setDevices(rows) })
      .catch((e) => { if (alive) { setDevices([]); toast.error(apiErrorToMessage(e)) } })
    api.get<string[]>('/vendors/').then((r) => { if (alive) setVendors(Array.isArray(r.data) ? r.data : []) }).catch(() => {})
    return () => { alive = false }
  }, [dev, devReload, toast])
  const vendorColor = useVendorColor(vendors)
  const devGroups = React.useMemo(() => groupDevicesByCustomer(devices ?? [], vendor), [devices, vendor])

  // ── Sistemi con issue aperte (riquadro sotto la cartina) ──
  const [hot, setHot] = React.useState<RepoAsset[] | null>(null)
  React.useEffect(() => {
    let alive = true
    fetchAll<RepoAsset>('/inventories/', { has_active_issue: true, ordering: 'name' }, 400)
      .then((rows) => { if (alive) setHot(rows) }).catch(() => { if (alive) setHot([]) })
    return () => { alive = false }
  }, [reloadKey])

  // ── Contenuto dei clienti aperti (siti + asset), caricato al bisogno ──
  const [content, setContent] = React.useState<Record<number, RepoCustomerContent | null>>({})
  const loadCustomer = React.useCallback(async (id: number) => {
    setContent((m) => ({ ...m, [id]: m[id] ?? null }))
    try {
      const [sites, assets] = await Promise.all([
        fetchAll<RepoSite>('/sites/', { customer: id, ordering: 'name' }),
        fetchAll<RepoAsset>('/inventories/', { customer: id, ordering: 'name' }),
      ])
      const bySite = new Map<number | null, RepoAsset[]>()
      assets.forEach((a) => { const k = a.site ?? null; bySite.set(k, [...(bySite.get(k) ?? []), a]) })
      // Solo i siti con almeno un asset, come nel conteggio "siti" dei clienti.
      const withAssets = sites.filter((s) => bySite.has(s.id)).map((s) => ({ ...s, assets: bySite.get(s.id)! }))
      const orphans = bySite.get(null)
      if (orphans?.length) withAssets.push({ id: -id, customer: id, name: 'Senza sito', assets: orphans })
      setContent((m) => ({ ...m, [id]: { sites: withAssets } }))
    } catch (e) {
      toast.error(apiErrorToMessage(e))
      setContent((m) => { const n = { ...m }; delete n[id]; return n })
    }
  }, [toast])

  // ── Stato della vista ──
  const [region, setRegion] = React.useState<RegionId | null>(null)
  const [mapProv, setMapProv] = React.useState<string | null>(null)
  const [openProv, setOpenProv] = React.useState<Set<string>>(() => new Set())
  const [openCust, setOpenCust] = React.useState<Set<number>>(() => new Set())
  const [openSite, setOpenSite] = React.useState<Set<number>>(() => new Set())
  const toggle = <T,>(set: React.Dispatch<React.SetStateAction<Set<T>>>, k: T, force?: boolean) =>
    set((s) => { const n = new Set(s); if (force ?? !n.has(k)) n.add(k); else n.delete(k); return n })

  const toggleCustomer = (id: number) => {
    const willOpen = !openCust.has(id)
    toggle(setOpenCust, id)
    if (willOpen && !(id in content)) void loadCustomer(id)
  }
  const toggleProvince = (p: string) => {
    if (!openProv.has(p)) setMapProv(p || null)
    toggle(setOpenProv, p)
  }

  // ── Ricerca ──
  const [q, setQ] = React.useState('')
  const [dq, setDq] = React.useState('')
  React.useEffect(() => { const t = window.setTimeout(() => setDq(q.trim()), 250); return () => window.clearTimeout(t) }, [q])
  const searchRef = React.useRef<HTMLInputElement>(null)
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (e.key !== '/' || t?.closest('input, textarea, select, [contenteditable="true"]')) return
      e.preventDefault(); searchRef.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const [found, setFound] = React.useState<{ q: string; assets: RepoAsset[]; sites: (RepoSite & { customer_name?: string })[] } | null>(null)
  React.useEffect(() => {
    if (dq.length < 2) { setFound(null); return }
    let alive = true
    Promise.all([
      api.get<Page<RepoAsset>>('/inventories/', { params: { asset_q: dq, page_size: 50, ordering: 'name' } }),
      api.get<Page<RepoSite & { customer_name?: string }>>('/sites/', { params: { search: dq, page_size: 30, ordering: 'name' } }),
    ]).then(([a, s]) => { if (alive) setFound({ q: dq, assets: a.data.results ?? [], sites: s.data.results ?? [] }) })
      .catch((e) => { if (alive) toast.error(apiErrorToMessage(e)) })
    return () => { alive = false }
  }, [dq, toast])

  // ── Aggregati ──
  const byId = React.useMemo(() => new Map((customers ?? []).map((c) => [c.id, c])), [customers])
  // In modalità Device solo i clienti con device seguiti (del vendor scelto, se c'è il filtro).
  const shownCustomers = React.useMemo(() => (dev ? (customers ?? []).filter((c) => devGroups.has(c.id)) : customers ?? []), [dev, customers, devGroups])
  const countOf = React.useCallback((c: RepoCustomer) => (dev ? devGroups.get(c.id)?.count ?? 0 : c.assets_count ?? 0), [dev, devGroups])
  const sitesOf = React.useCallback((c: RepoCustomer) => (dev ? devGroups.get(c.id)?.sites.length ?? 0 : c.sites_with_assets_count ?? 0), [dev, devGroups])
  const provinces = React.useMemo(() => {
    const m = new Map<string, RepoCustomer[]>()
    shownCustomers.forEach((c) => { const k = provKey(c); m.set(k, [...(m.get(k) ?? []), c]) })
    return m
  }, [shownCustomers])
  const assetCounts = React.useMemo(() => {
    const m: Record<string, number> = {}
    provinces.forEach((cs, k) => { if (k) m[k] = cs.reduce((n, c) => n + countOf(c), 0) })
    return m
  }, [provinces, countOf])
  const totals = React.useMemo(() => {
    const cs = shownCustomers
    return {
      customers: cs.length,
      sites: cs.reduce((n, c) => n + sitesOf(c), 0),
      assets: cs.reduce((n, c) => n + countOf(c), 0),
      provinces: [...provinces.keys()].filter(Boolean).length,
    }
  }, [shownCustomers, provinces, countOf, sitesOf])
  // Raggruppamento dell'elenco: per provincia (predefinito) o per città del cliente.
  const [groupBy, setGroupBy] = React.useState<'prov' | 'city'>('prov')
  const cities = React.useMemo(() => {
    const m = new Map<string, RepoCustomer[]>()
    for (const c of shownCustomers) {
      if (region && regionOf(provKey(c)) !== region) continue
      const k = (c.city ?? '').trim()
      // Stessa città scritta con maiuscole diverse: un solo gruppo.
      const key = [...m.keys()].find((x) => x.toLocaleLowerCase('it') === k.toLocaleLowerCase('it')) ?? k
      m.set(key, [...(m.get(key) ?? []), c])
    }
    return m
  }, [shownCustomers, region])
  const groups = groupBy === 'city' ? cities : provinces
  const list = React.useMemo(() => {
    if (groupBy === 'city') {
      const ks = [...cities.keys()].filter(Boolean).sort((a, b) => a.localeCompare(b, 'it'))
      if (cities.has('')) ks.push('')
      return ks
    }
    const ks = [...provinces.keys()].filter((k) => k && (!region || regionOf(k) === region))
      .sort((a, b) => (PROVINCE_NAME[a] ?? a).localeCompare(PROVINCE_NAME[b] ?? b, 'it'))
    if (!region && provinces.has('')) ks.push('')
    return ks
  }, [provinces, cities, region, groupBy])
  const provStats = (k: string) => {
    const cs = groups.get(k) ?? []
    return {
      cs, sites: cs.reduce((n, c) => n + sitesOf(c), 0),
      assets: cs.reduce((n, c) => n + countOf(c), 0),
      issues: dev ? 0 : cs.reduce((n, c) => n + (c.active_issue_count ?? 0), 0),
    }
  }
  const hotHere = React.useMemo(() => (hot ?? [])
    .filter((a) => !region || regionOf(provKey(byId.get(a.customer) ?? ({} as RepoCustomer))) === region)
    .sort((x, y) => (PRIO_ORDER[y.active_issue_priority ?? ''] ?? 0) - (PRIO_ORDER[x.active_issue_priority ?? ''] ?? 0) || x.name.localeCompare(y.name, 'it')),
  [hot, region, byId])
  const [hotAll, setHotAll] = React.useState(false)
  // Device per vendor del territorio (senza il filtro, che si sceglie proprio da qui).
  const vendorHere = React.useMemo(() => vendorCounts((devices ?? []).filter((d) => {
    if (!region) return true
    const c = byId.get(d.customer)
    return c ? regionOf(provKey(c)) === region : false
  }), vendors), [devices, vendors, region, byId])

  // ── Navigazione dalla cartina e dai risultati ──
  const listRef = React.useRef<HTMLDivElement>(null)
  const scrollToProv = (p: string) => window.setTimeout(() => listRef.current?.querySelector(`[data-prov="${p}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 50)
  const pickProvince = (p: string) => { setMapProv(p); setRegion(regionOf(p) ?? region); toggle(setOpenProv, p, true); scrollToProv(p) }
  const reveal = (customerId: number, siteId?: number | null) => {
    const c = byId.get(customerId)
    if (!c) return
    const p = provKey(c)
    setQ(''); setDq('')
    setRegion(p ? regionOf(p) : null); setMapProv(p || null)
    toggle(setOpenProv, p, true); toggle(setOpenCust, customerId, true)
    if (siteId) toggle(setOpenSite, siteId, true)
    if (!(customerId in content)) void loadCustomer(customerId)
    scrollToProv(p)
  }

  // Apertura diretta su un cliente (`?cliente=<id>`, dalla finestra del cliente).
  const [sp] = useSearchParams()
  const clienteParam = Number(sp.get('cliente')) || null
  const revealedRef = React.useRef<number | null>(null)
  React.useEffect(() => {
    if (!clienteParam || !customers || revealedRef.current === clienteParam || !byId.has(clienteParam)) return
    revealedRef.current = clienteParam
    reveal(clienteParam)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clienteParam, customers, byId])

  // ── Pannello dell'asset ──
  const [selectedId, setSelectedId] = React.useState<number | null>(null)
  const [detail, setDetail] = React.useState<InventoryCardDetail | null>(null)
  const loadDetail = React.useCallback(async (id: number) => {
    try { const r = await api.get<InventoryCardDetail>(`/inventories/${id}/`); setDetail(r.data) }
    catch (e) { toast.error(apiErrorToMessage(e)); setDetail(null) }
  }, [toast])
  const openAsset = (a: RepoAsset | number) => {
    const id = typeof a === 'number' ? a : a.id
    if (id !== selectedId) setDetail(null)
    setSelectedId(id)
    void loadDetail(id)
  }
  const closeAsset = React.useCallback(() => { setSelectedId(null); setDetail(null) }, [])
  const [devDetail, setDevDetail] = React.useState<DeviceDetail | null>(null)
  const loadDevice = React.useCallback(async (id: number) => {
    try { const r = await api.get<DeviceDetail>(`/devices/${id}/`); setDevDetail(r.data) }
    catch (e) { toast.error(apiErrorToMessage(e)); setDevDetail(null) }
  }, [toast])
  const openDevice = (d: DeviceListItem) => { void loadDevice(d.id) }
  const refreshCustomer = (cid: number) => { if (cid in content) void loadCustomer(cid); setReloadKey((k) => k + 1) }

  const openIssueFor = (a: { id: number; name: string; hostname?: string | null; knumber?: string | null; serial_number?: string | null; customer: number; customer_name?: string; site?: number | null }) => {
    navigate('/issues', { state: { createFromInventory: {
      inventoryId: a.id, inventoryName: a.name || a.hostname || a.knumber || `Inventario #${a.id}`,
      inventoryKnumber: a.knumber ?? null, inventorySerialNumber: a.serial_number ?? null, inventoryHostname: a.hostname ?? null,
      customerId: a.customer, customerName: a.customer_name || byId.get(a.customer)?.display_name || `Cliente #${a.customer}`, siteId: a.site ?? null,
    } } })
  }

  // ── Azioni su cliente, sito e asset ──
  const [vpn, setVpn] = React.useState<RepoCustomer | null>(null)
  const exportCustomer = async (c: RepoCustomer) => {
    try {
      const res = await api.get(`/customers/${c.id}/export-site-repository/`, { responseType: 'blob' })
      const url = URL.createObjectURL(new Blob([res.data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
      const a = document.createElement('a'); a.href = url; a.download = `site_repository_${c.code || c.id}.xlsx`
      document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url)
    } catch (e) { toast.error(apiErrorToMessage(e)) }
  }
  const goCustomer = (id: number) => navigate(`/customers${buildQuery({ open: id, return: returnTo })}`)
  const goSite = (id: number) => navigate(`/sites${buildQuery({ open: id, return: returnTo })}`)
  const goInventory = (id: number) => navigate(`/inventory${buildQuery({ open: id, return: returnTo })}`)

  const [menu, setMenu] = React.useState<MenuState | null>(null)
  const [del, setDel] = React.useState<MenuState | null>(null)
  const [delBusy, setDelBusy] = React.useState(false)
  const menuItems = React.useMemo<RowContextMenuItem[]>(() => {
    if (!menu) return []
    if (menu.kind === 'asset') {
      const a = menu.row
      return [
        { key: 'open', label: 'Apri', icon: <VisibilityOutlinedIcon fontSize="small" />, onClick: () => openAsset(a) },
        ...(canChange ? [{ key: 'edit', label: 'Modifica', icon: <EditIcon fontSize="small" />, onClick: () => goInventory(a.id) }] : []),
        ...(canAddIssue ? [{ key: 'issue', label: 'Nuova issue', icon: <ConfirmationNumberOutlinedIcon fontSize="small" />, onClick: () => openIssueFor(a) }] : []),
        ...(a.hostname ? [{ key: 'host', label: "Copia l'hostname", icon: <CampoIcon name="copy" />, onClick: async () => { await copyToClipboard(a.hostname!); toast.success('Copiato') } }] : []),
        ...(a.local_ip ? [{ key: 'ip', label: "Copia l'IP locale", icon: <CampoIcon name="copy" />, onClick: async () => { await copyToClipboard(a.local_ip!); toast.success('Copiato') } }] : []),
        ...(canDelete ? [{ key: 'delete', label: 'Elimina', icon: <DeleteOutlineIcon fontSize="small" />, onClick: () => setDel(menu), tone: 'danger' as const }] : []),
      ]
    }
    if (menu.kind === 'site') {
      const s = menu.row
      return [
        ...(canViewSite ? [{ key: 'open', label: 'Apri la scheda', icon: <VisibilityOutlinedIcon fontSize="small" />, onClick: () => goSite(s.id) }] : []),
        ...(canChangeSite ? [{ key: 'edit', label: 'Modifica', icon: <EditIcon fontSize="small" />, onClick: () => goSite(s.id) }] : []),
        ...(canDeleteSite ? [{ key: 'delete', label: 'Elimina', icon: <DeleteOutlineIcon fontSize="small" />, onClick: () => setDel(menu), tone: 'danger' as const }] : []),
      ]
    }
    const c = menu.row
    return [
      ...(canViewCustomer ? [{ key: 'open', label: 'Apri la scheda', icon: <VisibilityOutlinedIcon fontSize="small" />, onClick: () => goCustomer(c.id) }] : []),
      ...(canChangeCustomer ? [{ key: 'edit', label: 'Modifica', icon: <EditIcon fontSize="small" />, onClick: () => goCustomer(c.id) }] : []),
      ...(canViewCustomer ? [{ key: 'xls', label: 'Esporta Excel', icon: <GridOnOutlinedIcon fontSize="small" />, onClick: () => void exportCustomer(c) }] : []),
      ...(c.has_vpn ? [{ key: 'vpn', label: 'VPN', icon: <VpnLockIcon fontSize="small" sx={{ color: 'primary.main' }} />, onClick: () => setVpn(c), badge: 'configurata', badgeTone: 'success' as const }] : []),
      ...(canDeleteCustomer ? [{ key: 'delete', label: 'Elimina', icon: <DeleteOutlineIcon fontSize="small" />, onClick: () => setDel(menu), tone: 'danger' as const }] : []),
    ]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menu, canChange, canDelete, canAddIssue, canViewSite, canChangeSite, canDeleteSite, canViewCustomer, canChangeCustomer, canDeleteCustomer])

  const confirmDelete = async () => {
    if (!del) return
    setDelBusy(true)
    try {
      if (del.kind === 'asset') { await api.delete(`/inventories/${del.row.id}/`); toast.success('Asset spostato nel cestino'); if (selectedId === del.row.id) closeAsset(); refreshCustomer(del.row.customer) }
      else if (del.kind === 'site') { await api.delete(`/sites/${del.row.id}/`); toast.success('Sito spostato nel cestino'); refreshCustomer(del.row.customer) }
      else { await api.delete(`/customers/${del.row.id}/`); toast.success('Cliente spostato nel cestino'); setReloadKey((k) => k + 1) }
      setDel(null)
    } catch (e) { toast.error(apiErrorToMessage(e)) }
    finally { setDelBusy(false) }
  }
  const deleteCopy = !del ? { title: '', description: '' }
    : del.kind === 'asset' ? { title: "Eliminare l'asset?", description: "L'asset va nel cestino e si può ripristinare dalla pagina Inventari." }
    : del.kind === 'site' ? { title: 'Eliminare il sito?', description: 'Il sito va nel cestino e si può ripristinare dalla pagina Siti.' }
    : { title: 'Eliminare il cliente?', description: 'Il cliente va nel cestino e si può ripristinare dalla pagina Clienti.' }

  const openMenu = (kind: MenuState['kind']) => (row: RepoAsset | RepoSite | RepoCustomer, e: React.MouseEvent) =>
    setMenu({ kind, row, x: e.clientX + 2, y: e.clientY - 6 } as MenuState)

  // ─── Render ────────────────────────────────────────────────────────────────

  const searching = q.trim().length >= 2
  const meta = !customers || (dev && !devices) ? null : dev ? (
    <><b>{totals.customers}</b> clienti · <b>{totals.assets}</b> device seguiti in <b>{totals.provinces}</b> province</>
  ) : (
    <><b>{totals.customers}</b> clienti · <b>{totals.sites}</b> siti · <b>{totals.assets}</b> asset in <b>{totals.provinces}</b> province</>
  )
  const unit = dev ? 'device' : 'asset'
  const segSx = (on: boolean) => ({ height: 28, px: 1.25, gap: 0.75, borderRadius: '6px', fontSize: 12.5, fontWeight: on ? 600 : 400, color: on ? 'text.primary' : 'text.secondary', bgcolor: on ? 'background.paper' : 'transparent', '&.Mui-focusVisible': { boxShadow: (t: import('@mui/material/styles').Theme) => t.palette.archie.focusRing } })

  return (
    <Box sx={{ pb: 2 }}>
      {/* Testata: titolo e conteggi, ricerca sulla stessa riga */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2.5, mb: 2, flexWrap: 'wrap' }}>
        <Box sx={{ display: 'grid', gap: '2px', flex: 'none' }}>
          <Typography variant="h4" component="h1">Site Repository</Typography>
          <Typography component="span" sx={{ fontSize: 12, color: 'text.secondary', minHeight: 18, '& b': { color: 'text.primary', fontWeight: 600, fontVariantNumeric: 'tabular-nums' } }}>{meta}</Typography>
        </Box>
        {canViewDevices ? (
          <Box role="group" aria-label="Cosa mostrare" sx={{ display: 'inline-flex', p: '2px', border: '1px solid', borderColor: 'divider', borderRadius: '8px', bgcolor: 'archie.surface2', flex: 'none' }}>
            {([['it', TARGET_LABEL.inventory, 'server'], ['dev', TARGET_LABEL.device, 'activity']] as const).map(([k, l, icon]) => (
              <ButtonBase key={k} aria-pressed={mode === k} onClick={() => { if (mode !== k) setMode(k) }} sx={segSx(mode === k)}><CampoIcon name={icon} size={15} />{l}</ButtonBase>
            ))}
          </Box>
        ) : null}
        <Box component="label" sx={{
          flex: '1 1 360px', maxWidth: 560, ml: { md: 1 }, display: 'flex', alignItems: 'center', gap: 1, height: 38, px: 1.25,
          border: '1px solid', borderColor: 'archie.borderStrong', borderRadius: '8px', bgcolor: 'background.paper', color: 'text.secondary',
          '&:focus-within': { borderColor: 'primary.main', boxShadow: (t) => t.palette.archie.focusRing },
        }}>
          <CampoIcon name="search" size={16} />
          <InputBase inputRef={searchRef} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={dev ? 'Cerca seriale, modello, reparto, cliente o sito' : 'Cerca hostname, IP, K-Number, seriale, cliente o sito'}
            inputProps={{ 'aria-label': 'Cerca nel repository' }} sx={{ flex: 1, fontSize: 13, '& input::placeholder': { color: 'text.disabled', opacity: 1 } }}
            onKeyDown={(e) => { if (e.key === 'Escape') { setQ(''); (e.target as HTMLInputElement).blur() } }} />
          <Box component="kbd" sx={{ fontFamily: '"Geist Mono", monospace', fontSize: 11, px: 0.625, borderRadius: '4px', border: '1px solid', borderColor: 'divider', color: 'text.disabled' }}>/</Box>
        </Box>
      </Box>

      {searching && dev ? (
        <DeviceSearchResults q={q.trim()} devices={devices} vendor={vendor} vendorColor={vendorColor} onOpen={openDevice} onClear={() => setQ('')} />
      ) : searching ? (
        <SearchResults q={q.trim()} found={found} customers={customers ?? []} selectedId={selectedId}
          onOpenAsset={openAsset} onReveal={reveal} onClear={() => setQ('')} onAssetMenu={openMenu('asset')} />
      ) : (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '320px minmax(0,1fr)' }, gap: 1.5, alignItems: 'start' }}>
          {/* Sinistra: cartina e sistemi con issue aperte */}
          <Box component="aside" sx={{ ...panelSx, p: 1.5, display: 'grid', gap: 1.25, position: { lg: 'sticky' }, top: { lg: 0 } }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minHeight: 28, fontSize: 13 }}>
              {region ? (
                <>
                  <ButtonBase onClick={() => { setRegion(null); setMapProv(null) }} sx={[{ height: 26, pl: 0.5, pr: 1, gap: '2px', borderRadius: '6px', border: '1px solid', borderColor: 'divider', fontSize: 12, color: 'text.secondary', '&:hover': { bgcolor: 'archie.surface2' } }, focusInset]}>
                    <CampoIcon name="chevL" size={14} />Italia
                  </ButtonBase>
                  <b>{REGION_NAME[region]}</b>
                </>
              ) : <><b>Italia</b><Typography component="span" sx={{ fontSize: 12, color: 'text.secondary' }}>scegli una regione</Typography></>}
            </Box>
            <Box sx={{ px: 1, py: 0.5, borderRadius: '8px', bgcolor: 'archie.surface2' }}>
              {customers ? <RepoMap counts={assetCounts} region={region} selectedProvince={mapProv} onRegion={(r) => { setRegion(r); setMapProv(null) }} onProvince={pickProvince} />
                : <Skeleton variant="rounded" height={300} />}
            </Box>
            <Box aria-hidden sx={{ display: 'flex', alignItems: 'center', gap: 1, fontSize: 11, color: 'text.secondary', px: '2px' }}>
              <span>meno {unit}</span>
              <Box sx={(t) => ({ flex: 1, height: 6, borderRadius: '3px', background: `linear-gradient(90deg, color-mix(in oklab, ${t.palette.primary.main} 18%, ${t.palette.archie.surface2}), ${t.palette.primary.main})` })} />
              <span>più {unit}</span>
            </Box>
            {dev ? (
              <VendorPanel title={<>Device per vendor · {region ? REGION_NAME[region] : 'Italia'}</>} counts={vendorHere} vendor={vendor} vendorColor={vendorColor}
                onPick={(v) => { setVendor(v); setOpenProv(new Set()) }} />
            ) : <Box sx={{ display: 'grid', gap: '1px', borderTop: '1px solid', borderColor: 'divider', pt: 0.5 }}>
              <Typography component="h2" sx={{ ...groupTitleSx, p: '8px 4px 2px' }}>
                Sistemi con issue aperte · {region ? REGION_NAME[region] : 'Italia'} <Box component="span" sx={cntSx}>{hot ? hotHere.length : '…'}</Box>
              </Typography>
              {!hot ? <Box sx={{ py: 2, display: 'grid', placeItems: 'center' }}><CircularProgress size={16} /></Box>
                : hotHere.length ? (
                  <>
                    {(hotAll ? hotHere : hotHere.slice(0, 6)).map((a) => {
                      const c = byId.get(a.customer)
                      return (
                        <ButtonBase key={a.id} onClick={() => openAsset(a)} sx={[{
                          display: 'grid', gridTemplateColumns: '20px minmax(0,1fr) auto', gap: 1, alignItems: 'center', minHeight: 42, px: 1, py: 0.5,
                          borderRadius: '6px', border: '1px solid transparent', textAlign: 'left', '&:hover': { bgcolor: 'archie.surface2' },
                          ...(a.id === selectedId && { bgcolor: 'archie.field', borderColor: 'archie.fieldLine' }),
                        }, focusInset]}>
                          <AssetTypeIcon typeKey={a.type_key} label={a.type_label} />
                          <NameCell title={<><Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.name}</Box><PrioMark priority={a.active_issue_priority} /></>}
                            sub={[a.customer_name || c?.display_name, a.site_display_name || a.site_name].filter(Boolean).join(' › ')} />
                          <Box component="span" sx={{ fontSize: 11, fontWeight: 600, color: 'text.secondary' }}>{c ? provKey(c) : ''}</Box>
                        </ButtonBase>
                      )
                    })}
                    {hotHere.length > 6 ? (
                      <ButtonBase onClick={() => setHotAll((v) => !v)} sx={[{ justifyContent: 'flex-start', px: 1, py: 0.75, borderRadius: '6px', fontSize: 12, fontWeight: 550, color: 'primary.main', '&:hover': { textDecoration: 'underline' } }, focusInset]}>
                        {hotAll ? 'Mostra meno' : `Mostra tutti (${hotHere.length})`}
                      </ButtonBase>
                    ) : null}
                  </>
                ) : <Typography sx={{ m: 0.5, fontSize: 12, color: 'text.secondary' }}>Nessuna issue aperta sui sistemi di questo territorio.</Typography>}
            </Box>}
          </Box>

          {/* Destra: province in ordine alfabetico, si aprono sul posto */}
          <Box sx={{ display: 'grid', gap: 1.25, minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 2, px: '2px', pt: 0.5, flexWrap: 'wrap' }}>
              <Box>
                <Typography component="h2" sx={{ fontSize: 18, fontWeight: 650, letterSpacing: '-.01em' }}>{groupBy === 'city' ? (region ? `Città · ${REGION_NAME[region]}` : 'Tutte le città') : region ? `Province · ${REGION_NAME[region]}` : 'Tutte le province'}</Typography>
                <Typography component="span" sx={{ fontSize: 12, color: 'text.secondary' }}>{list.filter(Boolean).length} {groupBy === 'city' ? 'città' : 'province'} con {dev ? 'device seguiti' : 'clienti'}, in ordine alfabetico · clic per vedere i clienti</Typography>
                {dev && vendor ? (
                  <Box component="span" sx={{ ml: 1, display: 'inline-flex', alignItems: 'center', gap: 0.5, pl: 1, pr: 0.25, height: 22, borderRadius: 999, bgcolor: 'archie.field', fontSize: 12, fontWeight: 550, verticalAlign: 'middle' }}>
                    {vendor}
                    <ButtonBase aria-label="Togli il filtro vendor" onClick={() => setVendor(null)} sx={{ width: 18, height: 18, borderRadius: 999 }}><CampoIcon name="x" size={12} /></ButtonBase>
                  </Box>
                ) : null}
              </Box>
              <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'center' }}>
                <Box role="group" aria-label="Raggruppa per" sx={{ display: 'inline-flex', p: '2px', border: '1px solid', borderColor: 'divider', borderRadius: '8px', bgcolor: 'archie.surface2' }}>
                  {([['prov', 'Province'], ['city', 'Città']] as const).map(([k, l]) => (
                    <ButtonBase key={k} aria-pressed={groupBy === k} onClick={() => { setGroupBy(k); setOpenProv(new Set()) }}
                      sx={{ height: 26, px: 1.25, borderRadius: '6px', fontSize: 12.5, fontWeight: groupBy === k ? 600 : 400, color: groupBy === k ? 'text.primary' : 'text.secondary', bgcolor: groupBy === k ? 'background.paper' : 'transparent', '&.Mui-focusVisible': { boxShadow: (t) => t.palette.archie.focusRing } }}>{l}</ButtonBase>
                  ))}
                </Box>
                {openProv.size ? <Button size="small" variant="text" onClick={() => { setOpenProv(new Set()); setOpenCust(new Set()); setOpenSite(new Set()) }}>Chiudi tutte</Button> : null}
                {region ? <Button size="small" variant="text" onClick={() => { setRegion(null); setMapProv(null) }}>Mostra tutte</Button> : null}
              </Box>
            </Box>

            <Box ref={listRef} sx={{ ...panelSx, overflow: 'hidden' }}>
              <Box aria-hidden sx={{ ...(dev ? provColsDev : provCols), minHeight: 34, px: 1.75, bgcolor: 'archie.surface2', borderBottom: '1px solid', borderColor: 'divider', fontSize: 12, fontWeight: 550, color: 'text.secondary', '& > :nth-of-type(n+3)': { textAlign: 'right' } }}>
                <span /><span>{groupBy === 'city' ? 'Città' : 'Provincia'}</span><span>Clienti</span><span>Siti</span>{dev ? <span>{TARGET_LABEL.device}</span> : <><span>Asset</span><span>Con issue</span></>}
              </Box>
              {!customers || (dev && !devices) ? [0, 1, 2, 3].map((i) => <Box key={i} sx={{ px: 1.75, py: 1.25, borderBottom: '1px solid', borderColor: 'divider' }}><Skeleton width="40%" /><Skeleton width="20%" /></Box>)
                : !list.length ? <Typography sx={{ p: 3, fontSize: 13, color: 'text.secondary' }}>{dev ? (vendor ? `Nessun device ${vendor} seguito in questo territorio.` : 'Nessun device seguito in questo territorio. I device del Portal si seguono assegnando il vendor dall\'admin.') : 'Nessun cliente in questo territorio.'}</Typography>
                : list.map((p) => {
                  const st = provStats(p)
                  const open = openProv.has(p)
                  return (
                    <Box key={p || '-'} data-prov={p} sx={{ borderBottom: '1px solid', borderColor: 'divider', '&:last-of-type': { borderBottom: 0 }, scrollMarginTop: 12 }}>
                      <ButtonBase onClick={() => (groupBy === 'city' ? toggle(setOpenProv, p) : toggleProvince(p))} aria-expanded={open} sx={[dev ? provColsDev : provCols, {
                        width: '100%', minHeight: 52, px: 1.75, py: 0.75, textAlign: 'left', '&:hover': { bgcolor: 'archie.surface2' }, ...(open && { bgcolor: 'archie.surface2' }),
                      }, focusInset]}>
                        <Chevron open={open} />
                        <NameCell titleSx={open ? { color: 'primary.main' } : undefined}
                          title={groupBy === 'city' ? (p || <i>Senza città</i>) : p ? <>{PROVINCE_NAME[p] ?? p} <Box component="span" sx={{ fontSize: 11, fontWeight: 600, color: 'text.secondary' }}>{p}</Box></> : <i>Senza provincia</i>}
                          sub={groupBy === 'city' ? (p ? [...new Set(st.cs.map((c) => provKey(c)).filter(Boolean))].join(', ') : 'clienti senza città in anagrafica') : p ? REGION_NAME[regionOf(p) ?? ''] ?? '' : 'clienti senza provincia in anagrafica'} />
                        <Box component="span" sx={numSx}>{st.cs.length}</Box>
                        <Box component="span" sx={numSx}>{st.sites}</Box>
                        <Box component="span" sx={numSx}>{st.assets}</Box>
                        {dev ? null : <Box component="span" sx={numSx}>{st.issues ? <Box component="span" sx={{ color: 'info.main', fontWeight: 600 }}>{st.issues}</Box> : <Box component="span" sx={{ color: 'text.disabled' }}>—</Box>}</Box>}
                      </ButtonBase>
                      {open ? (
                        <Box sx={{ display: 'grid', gap: 1, pt: 0.5, pr: 1.5, pb: 1.5, pl: { xs: 1, sm: 4.25 }, bgcolor: 'archie.surface2' }}>
                          {st.cs.map((c) => dev ? (
                            <DeviceCustomerBlock key={c.id} c={c} group={devGroups.get(c.id)!} open={openCust.has(c.id)} onToggle={() => toggle(setOpenCust, c.id)}
                              openSites={openSite} onToggleSite={(id) => toggle(setOpenSite, id)} selectedId={devDetail?.id ?? null} vendorColor={vendorColor}
                              onOpenDevice={openDevice} onOpenCustomer={(x) => goCustomer(x.id)} />
                          ) : (
                            <CustomerBlock key={c.id} c={c} open={openCust.has(c.id)} onToggle={() => toggleCustomer(c.id)}
                              content={content[c.id]} openSites={openSite} onToggleSite={(id) => toggle(setOpenSite, id)} selectedId={selectedId} onOpenAsset={openAsset}
                              actions={{ onVpn: setVpn, onOpenCustomer: (x) => goCustomer(x.id), onExport: (x) => void exportCustomer(x) }}
                              onCustomerMenu={openMenu('customer')} onSiteMenu={openMenu('site')} onAssetMenu={openMenu('asset')} />
                          ))}
                        </Box>
                      ) : null}
                    </Box>
                  )
                })}
            </Box>
          </Box>
        </Box>
      )}

      {/* L'inventario si apre nella finestra dei record, con cliente e sito nella stessa finestra. */}
      {selectedId != null && detail ? (
        <RecordStackHost root={{ kind: 'inventory', id: detail.id, label: detail.name }} onClose={closeAsset}>
          <InventoryDetailModal
            detail={detail}
            statuses={statuses}
            types={types}
            canChange={canChange}
            canDelete={canDelete}
            canViewSecrets={canViewSecrets}
            canViewMaintenance={hasPerm(PERMS.maintenance.event.view)}
            canUploadReports={hasPerm(PERMS.maintenance.event.change)}
            onClose={closeAsset}
            onSaved={() => { void loadDetail(detail.id); refreshCustomer(detail.customer) }}
            onEditAll={() => goInventory(selectedId)}
            onDelete={() => setDel({ kind: 'asset', row: detail as RepoAsset, x: 0, y: 0 })}
            onRestore={async () => { try { await api.post(`/inventories/${selectedId}/restore/`); toast.success('Asset ripristinato'); await loadDetail(selectedId); refreshCustomer(detail.customer) } catch (e) { toast.error(apiErrorToMessage(e)) } }}
            onCopy={async (v: string) => { await copyToClipboard(v); toast.success('Copiato') }}
            onNewIssue={() => openIssueFor(detail)}
          />
        </RecordStackHost>
      ) : null}

      {devDetail ? (
        <DeviceDetailModal detail={devDetail} canChange={hasPerm(PERMS.device.device.change)} canDelete={hasPerm(PERMS.device.device.delete)}
          canViewContracts={hasPerm(PERMS.contracts.contract.view)} canViewMaintenance={hasPerm(PERMS.maintenance.plan.view)} onClose={() => setDevDetail(null)}
          onSaved={() => { void loadDevice(devDetail.id); setDevReload((n) => n + 1) }}
          onDelete={async () => { try { await api.delete(`/devices/${devDetail.id}/`); toast.success('Device spostato nel cestino'); setDevDetail(null); setDevReload((n) => n + 1) } catch (e) { toast.error(apiErrorToMessage(e)) } }}
          onRestore={async () => { try { await api.post(`/devices/${devDetail.id}/restore/`); toast.success('Device ripristinato'); await loadDevice(devDetail.id); setDevReload((n) => n + 1) } catch (e) { toast.error(apiErrorToMessage(e)) } }} />
      ) : null}

      {vpn ? <VpnModal open onClose={() => setVpn(null)} customerId={vpn.id} customerName={vpn.display_name || vpn.name} /> : null}

      <RowContextMenu open={Boolean(menu)} anchorPosition={menu ? { top: menu.y, left: menu.x } : undefined} onClose={() => setMenu(null)} items={menuItems} />
      <ConfirmDeleteDialog open={Boolean(del)} busy={delBusy} title={deleteCopy.title} description={deleteCopy.description} onClose={() => setDel(null)} onConfirm={confirmDelete} />
    </Box>
  )
}

// ─── Risultati di ricerca ────────────────────────────────────────────────────

function SearchResults({ q, found, customers, selectedId, onOpenAsset, onReveal, onClear, onAssetMenu }: {
  q: string
  found: { q: string; assets: RepoAsset[]; sites: (RepoSite & { customer_name?: string })[] } | null
  customers: RepoCustomer[]
  selectedId: number | null
  onOpenAsset: (a: RepoAsset) => void
  onReveal: (customerId: number, siteId?: number | null) => void
  onClear: () => void
  onAssetMenu: (a: RepoAsset, e: React.MouseEvent) => void
}) {
  const t = q.toLowerCase()
  const cs = customers.filter((c) => [c.name, c.display_name, c.code, c.city].some((v) => v && v.toLowerCase().includes(t)))
  const byId = new Map(customers.map((c) => [c.id, c]))
  const provOf = (cid: number) => { const c = byId.get(cid); const p = c ? provKey(c) : ''; return p ? PROVINCE_NAME[p] ?? p : '' }
  const path = (parts: (string | null | undefined)[]) => (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, fontSize: 11, color: 'text.disabled', whiteSpace: 'nowrap', overflow: 'hidden', minWidth: 0 }}>
      {parts.filter(Boolean).map((x, i) => <React.Fragment key={i}>{i ? <CampoIcon name="chevR" size={11} /> : null}<span>{x}</span></React.Fragment>)}
    </Box>
  )
  const head = (label: string, n: number) => <Typography component="h3" sx={{ p: '14px 14px 6px', fontSize: 12, fontWeight: 600, color: 'text.secondary', display: 'flex', alignItems: 'center', gap: 0.75 }}>{label}<Box component="span" sx={cntSx}>{n}</Box></Typography>
  const rowSx = [{ width: '100%', display: 'grid', gridTemplateColumns: '20px minmax(0,1fr) auto auto 14px', gap: 1.5, alignItems: 'center', minHeight: 48, px: 1.5, py: 0.75, borderBottom: '1px solid', borderColor: 'divider', textAlign: 'left', '&:hover': { bgcolor: 'archie.surface2' } }, focusInset]
  const stale = !found || found.q !== q
  const total = found ? found.assets.length + found.sites.length + cs.length : 0
  return (
    <Box component="section" aria-label="Risultati della ricerca" sx={{ ...panelSx, overflow: 'hidden' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1.75, py: 1.5, borderBottom: '1px solid', borderColor: 'divider', fontSize: 13, color: 'text.secondary' }}>
        {stale ? <><CircularProgress size={14} /> Cerco «{q}»…</> : <><Box component="b" sx={{ color: 'text.primary' }}>{total}</Box> risultati per «{q}»</>}
        <Button size="small" variant="text" onClick={onClear} sx={{ ml: 'auto' }}>Cancella ricerca</Button>
      </Box>
      {found ? (
        <Box sx={{ opacity: stale ? 0.55 : 1, transition: 'opacity .15s' }}>
          {found.assets.length ? (
            <>
              {head('Sistemi', found.assets.length)}
              <AssetHead />
              {found.assets.map((a) => (
                <Box key={a.id} sx={{ borderBottom: '1px solid', borderColor: 'divider', '& > button': { borderBottom: 0 } }}>
                  <Box sx={{ pt: 1, pl: 6.5, pr: 1.5 }}>{path([provOf(a.customer), a.customer_name, a.site_display_name || a.site_name])}</Box>
                  <AssetRow a={a} q={q} selected={a.id === selectedId} onOpen={onOpenAsset} onContextMenu={onAssetMenu} />
                </Box>
              ))}
            </>
          ) : null}
          {found.sites.length ? (
            <>
              {head('Siti', found.sites.length)}
              {found.sites.map((s) => (
                <ButtonBase key={s.id} onClick={() => onReveal(s.customer, s.id)} sx={rowSx}>
                  <Box component="span" sx={{ color: 'primary.main', display: 'grid', placeItems: 'center' }}><CampoIcon name="pin" size={17} /></Box>
                  <NameCell title={<Highlight text={s.display_name || s.name} q={q} />} sub={[s.address_line1, s.city].filter(Boolean).join(', ') || 'Nessun indirizzo'} />
                  {path([provOf(s.customer), s.customer_name])}
                  <span />
                  <Box component="span" sx={{ color: 'text.disabled', display: 'inline-flex' }}><CampoIcon name="chevR" size={14} /></Box>
                </ButtonBase>
              ))}
            </>
          ) : null}
          {cs.length ? (
            <>
              {head('Clienti', cs.length)}
              {cs.map((c) => (
                <ButtonBase key={c.id} onClick={() => onReveal(c.id)} sx={rowSx}>
                  <Box component="span" sx={{ color: 'primary.main', display: 'grid', placeItems: 'center' }}><CampoIcon name="building" size={17} /></Box>
                  <NameCell title={<Highlight text={c.display_name || c.name} q={q} />}
                    sub={c.primary_contact_name || undefined} />
                  <Box component="span" sx={{ fontSize: 11, color: 'text.disabled' }}>{provOf(c.id) || 'Senza provincia'}</Box>
                  <Box component="span" sx={{ fontSize: 12, color: 'text.secondary', whiteSpace: 'nowrap' }}>{c.sites_with_assets_count ?? 0} siti · {c.assets_count ?? 0} asset</Box>
                  <Box component="span" sx={{ color: 'text.disabled', display: 'inline-flex' }}><CampoIcon name="chevR" size={14} /></Box>
                </ButtonBase>
              ))}
            </>
          ) : null}
          {!total && !stale ? <Typography sx={{ px: 1.75, py: 3, fontSize: 13, color: 'text.secondary' }}>Nessun sistema, sito o cliente corrisponde a «{q}». Prova con parte dell'hostname o dell'IP.</Typography> : null}
        </Box>
      ) : null}
    </Box>
  )
}

// ─── Risultati di ricerca: device ────────────────────────────────────────────

function DeviceSearchResults({ q, devices, vendor, vendorColor, onOpen, onClear }: {
  q: string
  devices: DeviceListItem[] | null
  vendor: string | null
  vendorColor: (v: string) => string
  onOpen: (d: DeviceListItem) => void
  onClear: () => void
}) {
  const hits = (devices ?? []).filter((d) => (!vendor || d.vendor === vendor) && matchDevice(d, q))
  return (
    <Box component="section" aria-label="Risultati della ricerca" sx={{ ...panelSx, overflow: 'hidden' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1.75, py: 1.5, borderBottom: '1px solid', borderColor: 'divider', fontSize: 13, color: 'text.secondary' }}>
        {devices ? <><Box component="b" sx={{ color: 'text.primary' }}>{hits.length}</Box> device per «{q}»</> : <><CircularProgress size={14} /> Cerco «{q}»…</>}
        <Button size="small" variant="text" onClick={onClear} sx={{ ml: 'auto' }}>Cancella ricerca</Button>
      </Box>
      {hits.length ? (
        <>
          <DeviceHead />
          {hits.map((d) => (
            <DeviceRow key={d.id} d={d} q={q} vendorColor={vendorColor} selected={false} onOpen={onOpen}
              sub={[d.type_name, d.customer_name, d.site_display_name || d.site_name].filter(Boolean).join(' · ')} />
          ))}
        </>
      ) : devices ? <Typography sx={{ px: 1.75, py: 3, fontSize: 13, color: 'text.secondary' }}>Nessun device seguito corrisponde a «{q}». Prova con il seriale, il modello o il reparto.</Typography> : null}
    </Box>
  )
}
