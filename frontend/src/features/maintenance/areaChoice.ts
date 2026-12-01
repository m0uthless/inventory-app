/** Scelta dell'area nelle pagine della Manutenzione (anteprima mt-base, interruttore delle aree). */
export type MtAreaChoice = 'all' | 'none' | number

/** Parametri per `/maintenance-plans/`, `todo/`, `todo-stats/`: `area=<id>` o `area=none`. */
export const mtAreaParams = (c: MtAreaChoice): Record<string, string | number> => (c === 'all' ? {} : { area: c })

/** Si parte dalla propria area se c'è, altrimenti da tutte (come le Issue). */
export const defaultMtArea = (myArea: number | null): MtAreaChoice => (myArea != null ? myArea : 'all')

/** Lettura/scrittura della scelta nel browser, con una chiave per pagina (Manutenzione, Purchase Order). */
export function makeAreaChoice(key: string) {
  return {
    read(): MtAreaChoice | null {
      try {
        const v = localStorage.getItem(key)
        if (v === 'all' || v === 'none') return v
        return v && /^\d+$/.test(v) ? Number(v) : null
      } catch { return null }
    },
    save(c: MtAreaChoice) { try { localStorage.setItem(key, String(c)) } catch { /* solo in memoria */ } },
  }
}

const mt = makeAreaChoice('mt_area_choice')
export const readMtArea = mt.read
export const saveMtArea = mt.save
