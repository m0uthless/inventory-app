import type { DeviceListItem } from '../devices/types'

/** Site Repository in modalità Device: device seguiti raggruppati per cliente e sito. */
export type DeviceSite = { id: number; name: string; devices: DeviceListItem[] }
export type DeviceCustomerGroup = { count: number; sites: DeviceSite[] }

export function groupDevicesByCustomer(devices: DeviceListItem[], vendor?: string | null): Map<number, DeviceCustomerGroup> {
  const out = new Map<number, DeviceCustomerGroup>()
  for (const d of devices) {
    if (vendor && d.vendor !== vendor) continue
    const g = out.get(d.customer) ?? { count: 0, sites: [] }
    const sid = d.site ?? -d.customer
    let s = g.sites.find((x) => x.id === sid)
    if (!s) {
      s = { id: sid, name: d.site ? d.site_display_name || d.site_name || `Sito #${d.site}` : 'Senza sito', devices: [] }
      g.sites.push(s)
    }
    s.devices.push(d)
    g.count += 1
    out.set(d.customer, g)
  }
  for (const g of out.values()) g.sites.sort((a, b) => (a.id < 0 ? 1 : b.id < 0 ? -1 : a.name.localeCompare(b.name, 'it')))
  return out
}

/** [vendor, numero di device] nell'ordine dell'elenco «Vendor». */
export function vendorCounts(devices: DeviceListItem[], vendors: string[]): [string, number][] {
  return vendors.map((v) => [v, devices.filter((d) => d.vendor === v).length])
}

export function matchDevice(d: DeviceListItem, q: string): boolean {
  const t = q.trim().toLowerCase()
  if (!t) return true
  return [d.serial_number, d.model, d.manufacturer_name, d.type_name, d.reparto, d.room, d.customer_name, d.site_display_name, d.site_name]
    .some((v) => v && v.toLowerCase().includes(t))
}
