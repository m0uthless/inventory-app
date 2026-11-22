import { describe, expect, it } from 'vitest'
import { groupDevicesByCustomer, matchDevice, vendorCounts } from './deviceRepo'
import type { DeviceListItem } from '../devices/types'

const dev = (id: number, customer: number, site: number | null, vendor: string, extra: Partial<DeviceListItem> = {}): DeviceListItem => ({
  id, customer, site, site_name: site ? `Sito ${site}` : null, type: 1, type_name: 'TC', status: 1, status_name: 'In uso',
  manufacturer: 1, manufacturer_name: 'Philips', model: 'Incisive', serial_number: `SN${id}`, inventario: null, vendor, reparto: 'Radiologia', ...extra,
})

describe('deviceRepo', () => {
  const ds = [dev(1, 10, 100, 'Philips'), dev(2, 10, 100, 'Biotron'), dev(3, 10, 101, 'Philips'), dev(4, 20, null, 'Biotron')]

  it('raggruppa per cliente e sito, con i conteggi', () => {
    const g = groupDevicesByCustomer(ds)
    expect(g.get(10)?.count).toBe(3)
    expect(g.get(10)?.sites.map((s) => [s.id, s.devices.length])).toEqual([[100, 2], [101, 1]])
    expect(g.get(20)?.sites[0]).toMatchObject({ id: -20, name: 'Senza sito' })
  })

  it('filtra per vendor: i clienti senza device di quel vendor spariscono', () => {
    const g = groupDevicesByCustomer(ds, 'Philips')
    expect([...g.keys()]).toEqual([10])
    expect(g.get(10)?.count).toBe(2)
    expect(g.get(10)?.sites.map((s) => s.id)).toEqual([100, 101])
  })

  it('conta i device per vendor nell’ordine dell’elenco', () => {
    expect(vendorCounts(ds, ['Biotron', 'Philips', 'Medical Imaging'])).toEqual([['Biotron', 2], ['Philips', 2], ['Medical Imaging', 0]])
  })

  it('cerca per seriale, modello, produttore, tipo, reparto, stanza', () => {
    const d = dev(5, 10, 100, 'Philips', { room: 'Sala 2' })
    for (const q of ['sn5', 'incis', 'philips', 'tc', 'radiolog', 'sala 2']) expect(matchDevice(d, q)).toBe(true)
    expect(matchDevice(d, 'xyz')).toBe(false)
  })
})
