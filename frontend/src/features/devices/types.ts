/** Riga di `/api/devices/` (DeviceListSerializer) — solo i campi usati da Archie. */
export type DeviceListItem = {
  id: number
  customer: number
  customer_name?: string | null
  site: number | null
  site_name?: string | null
  site_display_name?: string | null
  type: number | null
  type_name?: string | null
  status: number | null
  status_name?: string | null
  manufacturer: number | null
  manufacturer_name?: string | null
  model: string | null
  serial_number: string | null
  inventario: string | null
  /** Vendor che segue il device (elenco «Vendor» delle Impostazioni). */
  vendor: string
  reparto?: string | null
  room?: string | null
  updated_at?: string | null
  deleted_at?: string | null
}

export type DeviceRispacsLink = { id: number; rispacs: number; rispacs_name?: string | null; rispacs_ip?: string | null; rispacs_port?: number | null; rispacs_aetitle?: string | null }

/** Dettaglio `/api/devices/<id>/`: campi di Archie più quelli del Portal (in sola lettura). */
export type DeviceDetail = DeviceListItem & {
  note: string | null
  location?: string | null
  customer_code?: string | null
  ip?: string | null
  aetitle?: string | null
  vlan?: boolean
  wifi?: boolean
  rispacs?: boolean
  dose?: boolean
  manufacturer_logo_url?: string | null
  rispacs_links?: DeviceRispacsLink[]
}

export type DeviceLookup = { id: number; name: string }

/**
 * Form dei campi gestibili da Archie (spec 2026-11-21). Numero di inventario, IP,
 * AE Title e i flag VLAN/DoseSR/WiFi/RIS-PACS restano esclusivi del Portal.
 * Le FK usano `''` per "non selezionato".
 */
export type DeviceBaseForm = {
  site: number | ''
  type: number | ''
  status: number | ''
  manufacturer: number | ''
  model: string
  serial_number: string
  note: string
  vendor: string
  reparto: string
  room: string
  location: string
}

export const EMPTY_DEVICE_FORM: DeviceBaseForm = {
  site: '',
  type: '',
  status: '',
  manufacturer: '',
  model: '',
  serial_number: '',
  note: '',
  vendor: '',
  reparto: '',
  room: '',
  location: '',
}

export function deviceToForm(d: DeviceDetail): DeviceBaseForm {
  return {
    site: d.site ?? '',
    type: d.type ?? '',
    status: d.status ?? '',
    manufacturer: d.manufacturer ?? '',
    model: d.model ?? '',
    serial_number: d.serial_number ?? '',
    note: d.note ?? '',
    vendor: d.vendor ?? '',
    reparto: d.reparto ?? '',
    room: d.room ?? '',
    location: d.location ?? '',
  }
}

/** Etichetta leggibile di un device (tipo · produttore modello · S/N). */
export function deviceLabel(d: Pick<DeviceListItem, 'id' | 'type_name' | 'manufacturer_name' | 'model' | 'serial_number'>): string {
  const name = [d.manufacturer_name, d.model].filter(Boolean).join(' ')
  const parts = [d.type_name, name, d.serial_number ? `S/N ${d.serial_number}` : null].filter(Boolean)
  return parts.length ? parts.join(' · ') : `Device #${d.id}`
}
