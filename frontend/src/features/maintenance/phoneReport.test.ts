import { describe, expect, it } from 'vitest'
import { matchesTarget, parsePhoneTargets, phoneReportPath, selectionCustomer, signable } from './mtModel'
import type { TodoRow } from '../../pages/maintenanceTypes'

const inv = (plan: number, id: number, customer = 1, extra: Partial<TodoRow> = {}) =>
  ({ target: 'inventory', plan_id: plan, inventory_id: id, customer_id: customer, ...extra }) as TodoRow
const dev = (plan: number, id: number) => ({ target: 'device', plan_id: plan, device_id: id, customer_id: 1 }) as TodoRow

describe('Rapportino unico dal telefono', () => {
  it('il primo sistema va nel percorso, gli altri in ?altri=', () => {
    expect(phoneReportPath([inv(5, 12)])).toBe('/m/rapportino/5/inventory/12')
    expect(phoneReportPath([inv(5, 12), inv(5, 13), dev(7, 41)])).toBe('/m/rapportino/5/inventory/12?altri=5.i.13,7.d.41')
  })

  it('legge ?altri= scartando voci rotte e doppioni', () => {
    const t = parsePhoneTargets('5.i.13,x,7.d.41,5.i.13,9.z.1')
    expect(t).toEqual([{ plan: 5, target: 'inventory', id: 13 }, { plan: 7, target: 'device', id: 41 }])
    expect(matchesTarget(dev(7, 41), t[1])).toBe(true)
    expect(matchesTarget(inv(7, 41), t[1])).toBe(false)
  })

  it('si firma solo per lo stesso cliente e senza rapportino nel ciclo', () => {
    expect(signable([inv(5, 12), inv(6, 13)]).ok).toBe(true)
    expect(signable([inv(5, 12), inv(6, 13, 2)]).reason).toMatch(/solo cliente/)
    expect(signable([]).ok).toBe(false)
  })

  it('il cliente della selezione è quello della prima scadenza scelta', () => {
    expect(selectionCustomer(new Map())).toBeNull()
    expect(selectionCustomer(new Map([['a', inv(5, 12, 4)], ['b', inv(6, 13, 4)]]))).toBe(4)
  })
})
