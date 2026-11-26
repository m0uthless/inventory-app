import { describe, expect, it } from 'vitest'
import { durText, firstTakeover, pairOf } from './recordTime'

describe('recordTime', () => {
  it('durText sceglie minuti, ore o giorni', () => {
    expect(durText(60e3)).toBe('1 minuto')
    expect(durText(10e3)).toBe('1 minuto')
    expect(durText(5 * 36e5)).toBe('5 ore')
    expect(durText(3 * 864e5)).toBe('3 giorni')
  })

  it('pairOf legge [da, a] e {from, to}', () => {
    expect(pairOf(['a', 'b'])).toEqual(['a', 'b'])
    expect(pairOf({ from: 1, to: 2 })).toEqual([1, 2])
    expect(pairOf(null)).toBeNull()
  })

  it('firstTakeover trova la prima modifica che mette in lavorazione o assegna', () => {
    const ev = [
      { action: 'update', created_at: '2026-11-03T10:00:00Z', changes: { status: ['open', 'in_progress'] } },
      { action: 'update', created_at: '2026-11-02T10:00:00Z', changes: { assigned_to: { from: null, to: 4 } } },
      { action: 'update', created_at: '2026-11-01T10:00:00Z', changes: { priority: ['low', 'high'] } },
    ]
    expect(firstTakeover(ev, 'in_progress')?.created_at).toBe('2026-11-02T10:00:00Z')
    expect(firstTakeover([ev[2]], 'in_progress')).toBeUndefined()
  })
})
