import { AreaMenu } from '../../ui/campo'
import type { MtAreaChoice } from './areaChoice'

type Area = { id: number; label: string }

/**
 * Scelta dell'area della Manutenzione (e dei Purchase Order): la propria area,
 * le altre per chi vede tutte le aree, «Senza area» e «Tutte». Menu compatto che
 * sta nella linguetta accanto al titolo (anteprima th-base, proposta D).
 */
export default function MtAreaSwitch({ areas, value, onChange, myArea, canSeeAll }: {
  areas: Area[]; value: MtAreaChoice; onChange: (c: MtAreaChoice) => void; myArea: number | null; canSeeAll: boolean
}) {
  // Chi non vede tutte le aree sceglie solo fra la propria, «Senza area» e «Tutte» (le sue).
  const shown = canSeeAll ? areas : areas.filter((a) => a.id === myArea)
  if (!areas.length) return null
  return (
    <AreaMenu<MtAreaChoice> value={value} onChange={onChange} options={[
      ...shown.map((a) => ({ key: a.id as MtAreaChoice, label: a.label, mine: a.id === myArea })),
      { key: 'none' as MtAreaChoice, label: 'Senza area' },
      { key: 'all' as MtAreaChoice, label: 'Tutte' },
    ]} />
  )
}
