import { beforeEach, describe, expect, it } from 'vitest'
import { defaultMtArea, makeAreaChoice, mtAreaParams, readMtArea, saveMtArea } from './areaChoice'

describe('areaChoice (Manutenzione)', () => {
  beforeEach(() => localStorage.clear())
  it('parametri per area, senza area e tutte', () => {
    expect(mtAreaParams(4)).toEqual({ area: 4 })
    expect(mtAreaParams('none')).toEqual({ area: 'none' })
    expect(mtAreaParams('all')).toEqual({})
  })
  it('si parte dalla propria area, altrimenti da tutte', () => {
    expect(defaultMtArea(3)).toBe(3)
    expect(defaultMtArea(null)).toBe('all')
  })
  it('la scelta resta nel browser', () => {
    expect(readMtArea()).toBeNull()
    saveMtArea(7); expect(readMtArea()).toBe(7)
    saveMtArea('none'); expect(readMtArea()).toBe('none')
  })
  it('la scelta dei PO ha la sua chiave e non tocca quella della Manutenzione', () => {
    const po = makeAreaChoice('po_area_choice')
    expect(po.read()).toBeNull()
    saveMtArea(3); po.save('none')
    expect(po.read()).toBe('none')
    expect(readMtArea()).toBe(3)
    expect(localStorage.getItem('po_area_choice')).toBe('none')
  })
})
