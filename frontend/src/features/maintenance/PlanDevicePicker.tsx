import * as React from 'react'
import { Box, ButtonBase, Checkbox, InputBase, Typography } from '@mui/material'

import { fetchAll } from '../../api/fetchAll'
import { CampoIcon } from '../../ui/campo'

/** Device del cliente come li dà /devices/ (in Archie solo quelli seguiti). */
export type PickDevice = {
  id: number
  site?: number | null
  site_name?: string | null
  site_display_name?: string | null
  type_name?: string | null
  manufacturer_name?: string | null
  model?: string | null
  serial_number?: string | null
  reparto?: string | null
  room?: string | null
}

const pickDeviceLabel = (d: PickDevice) => [d.type_name, d.manufacturer_name, d.model].filter(Boolean).join(' ') || `Device #${d.id}`

type Props = {
  customerId: number | null
  value: number[]
  onChange: (ids: number[]) => void
  /** Device da non proporre (es. già membri del piano che si sta modificando). */
  exclude?: number[]
  error?: string
}

/** Elenco dei device seguiti del cliente, divisi per sito, con ricerca e «Scegli tutti»
 *  (anteprima design-previews/mtd-base.html). Segna quelli già in un piano. */
export default function PlanDevicePicker({ customerId, value, onChange, exclude = [], error }: Props) {
  const [devices, setDevices] = React.useState<PickDevice[] | null>(null)
  const [inPlans, setInPlans] = React.useState<Map<number, number>>(new Map())
  const [q, setQ] = React.useState('')

  React.useEffect(() => {
    setQ('')
    if (customerId == null) { setDevices(null); return }
    let alive = true
    setDevices(null)
    Promise.all([
      fetchAll<PickDevice>('/devices/', { customer: customerId, ordering: 'site__name' }),
      fetchAll<{ device: number }>('/maintenance-plan-devices/', { customer: customerId }).catch(() => [] as { device: number }[]),
    ]).then(([devs, mem]) => {
      if (!alive) return
      const m = new Map<number, number>()
      mem.forEach((x) => m.set(x.device, (m.get(x.device) ?? 0) + 1))
      setDevices(devs); setInPlans(m)
    }).catch(() => { if (alive) setDevices([]) })
    return () => { alive = false }
  }, [customerId])

  const all = (devices ?? []).filter((d) => !exclude.includes(d.id))
  const needle = q.trim().toLowerCase()
  const shown = needle ? all.filter((d) => [pickDeviceLabel(d), d.serial_number, d.reparto, d.room, d.site_display_name || d.site_name].join(' ').toLowerCase().includes(needle)) : all
  const groups = new Map<string, PickDevice[]>()
  shown.forEach((d) => { const k = d.site_display_name || d.site_name || 'Senza sito'; groups.set(k, [...(groups.get(k) ?? []), d]) })
  const toggle = (id: number) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id])
  const allOn = all.length > 0 && all.every((d) => value.includes(d.id))

  const box = { mt: 0.75, border: '1px solid', borderColor: error ? 'error.main' : 'divider', borderRadius: '8px' }
  const empty = (t: string) => <Box sx={{ ...box, borderStyle: 'dashed', p: 2.25, textAlign: 'center', fontSize: 12.5, color: 'text.secondary' }}>{t}</Box>

  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 1 }}>
        <Typography component="span" sx={{ fontSize: 12.5, fontWeight: 600 }}>
          Device <Box component="span" sx={{ color: 'error.main' }}>*</Box>
          <Box component="span" sx={{ fontWeight: 400, color: 'text.secondary' }}> · {value.length} scelti{devices ? ` su ${all.length} seguiti` : ''}</Box>
        </Typography>
        {all.length ? <ButtonBase onClick={() => onChange(allOn ? [] : all.map((d) => d.id))} sx={{ fontSize: 12.5, fontWeight: 600, color: 'primary.main', borderRadius: '4px' }}>{allOn ? 'Togli tutti' : 'Scegli tutti'}</ButtonBase> : null}
      </Box>
      {customerId == null ? empty('Scegli prima il cliente: qui compaiono i suoi device seguiti.')
        : devices == null ? empty('Caricamento dei device…')
          : !all.length ? empty('Questo cliente non ha device seguiti. Si aggiungono dalla pagina Device o dal cliente.')
            : (
              <>
                <Box component="label" sx={{ mt: 0.75, display: 'flex', alignItems: 'center', gap: 1, height: 34, px: 1.25, border: '1px solid', borderColor: 'divider', borderRadius: '8px', color: 'text.secondary', '&:focus-within': { borderColor: 'archie.fieldLine', boxShadow: (t) => t.palette.archie.focusRing } }}>
                  <CampoIcon name="search" size={15} />
                  <InputBase value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cerca tipo, modello, seriale, reparto…" inputProps={{ 'aria-label': 'Cerca device' }} sx={{ flex: 1, fontSize: 13 }} />
                </Box>
                <Box sx={{ ...box, maxHeight: 260, overflowY: 'auto' }}>
                  {[...groups.entries()].map(([site, list]) => (
                    <React.Fragment key={site}>
                      <Box sx={{ position: 'sticky', top: 0, zIndex: 1, display: 'flex', alignItems: 'center', gap: 0.75, px: 1.5, py: 0.75, bgcolor: 'archie.surface2', borderBottom: '1px solid', borderColor: 'divider', fontSize: 11.5, fontWeight: 600, color: 'text.secondary' }}>
                        <CampoIcon name="pin" size={13} />{site}<Box component="span" sx={{ ml: 'auto', fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>{list.length}</Box>
                      </Box>
                      {list.map((d) => {
                        const on = value.includes(d.id); const n = inPlans.get(d.id) ?? 0
                        const where = [d.reparto, d.room].filter(Boolean).join(' › ')
                        return (
                          <Box key={d.id} component="label" sx={{ display: 'grid', gridTemplateColumns: '28px minmax(0, 1fr) auto', gap: 1, alignItems: 'center', px: 1, py: 0.5, borderBottom: '1px solid', borderColor: 'divider', cursor: 'pointer', bgcolor: on ? 'archie.field' : 'transparent', '&:last-child': { borderBottom: 0 }, '&:hover': { bgcolor: on ? 'archie.field' : 'archie.surface2' } }}>
                            <Checkbox size="small" checked={on} onChange={() => toggle(d.id)} slotProps={{ input: { 'aria-label': `${pickDeviceLabel(d)}${d.serial_number ? ` SN ${d.serial_number}` : ''}` } }} sx={{ p: 0.5 }} />
                            <Box sx={{ minWidth: 0 }}>
                              <Typography noWrap sx={{ fontSize: 13, fontWeight: 550 }}>{pickDeviceLabel(d)}</Typography>
                              <Typography noWrap sx={{ fontSize: 12, color: 'text.secondary' }}>
                                {d.serial_number ? <Box component="span" sx={{ fontFamily: '"Geist Mono", monospace', fontSize: 11 }}>SN {d.serial_number}</Box> : null}
                                {d.serial_number && where ? ' · ' : ''}{where}
                              </Typography>
                            </Box>
                            <Typography component="span" sx={{ fontSize: 11, whiteSpace: 'nowrap', color: n ? 'text.secondary' : 'warning.main', fontWeight: n ? 400 : 550 }}>{n ? `già in ${n} ${n === 1 ? 'piano' : 'piani'}` : 'senza piano'}</Typography>
                          </Box>
                        )
                      })}
                    </React.Fragment>
                  ))}
                  {!groups.size ? <Box sx={{ p: 2, textAlign: 'center', fontSize: 12.5, color: 'text.secondary' }}>Nessun device con questa ricerca.</Box> : null}
                </Box>
              </>
            )}
      {error ? <Typography sx={{ mt: 0.5, fontSize: 11.5, color: 'error.main' }}>{error}</Typography> : null}
    </Box>
  )
}
