import { describe, expect, it } from 'vitest'
import { unsignedIds } from './mtModel'

describe('unsignedIds', () => {
  const rows = [{ id: 1, report: null }, { id: 2, report: { number: 5 } }, { id: 3 }]
  it('scarta i rapportini firmati dalla selezione', () => {
    expect(unsignedIds([1, 2, 3], rows)).toEqual([1, 3])
  })
  it('solo firmati: nessun id (il pulsante Elimina resta disabilitato)', () => {
    expect(unsignedIds([2], rows)).toEqual([])
  })
})
