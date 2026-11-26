/* Conti del tempo per la card «Tempo» (RecordTime.tsx). */

export const DAY = 864e5

/** «12 minuti», «5 ore», «3 giorni». */
export function durText(ms: number) {
  const m = Math.max(1, Math.round(Math.abs(ms) / 6e4))
  if (m < 60) return `${m} ${m === 1 ? 'minuto' : 'minuti'}`
  const h = Math.round(Math.abs(ms) / 36e5)
  const g = Math.floor(h / 24)
  return g >= 1 ? `${g} ${g === 1 ? 'giorno' : 'giorni'}` : `${h} ${h === 1 ? 'ora' : 'ore'}`
}

/** Le modifiche dell'audit arrivano come [da, a] o {from, to}. */
export const pairOf = (v: unknown): [unknown, unknown] | null => {
  if (!v) return null
  if (Array.isArray(v)) return [v[0], v[1]]
  const o = v as { from?: unknown; to?: unknown }
  return [o.from, o.to]
}

type ChangeEvent = { action: string; created_at: string; changes?: unknown }

/** Presa in carico: la prima modifica che porta lo stato a `workingStatus` o dà un assegnatario. */
export function firstTakeover<E extends ChangeEvent>(events: E[] | null | undefined, workingStatus: string): E | undefined {
  return [...(events ?? [])].filter((e) => e.action === 'update').sort((a, b) => a.created_at.localeCompare(b.created_at)).find((e) => {
    const ch = (e.changes ?? {}) as Record<string, unknown>
    const st = pairOf(ch.status)
    const as = pairOf(ch.assigned_to)
    return (st && st[1] === workingStatus) || (as && as[1] != null && as[1] !== '')
  })
}
