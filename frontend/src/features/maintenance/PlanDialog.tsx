import * as React from 'react'
import { Autocomplete, Box, Button, ButtonBase, Dialog, IconButton, MenuItem, Switch, TextField, Typography, useMediaQuery } from '@mui/material'
import { useTheme } from '@mui/material/styles'
import CheckIcon from '@mui/icons-material/Check'

import { api } from '@shared/api/client'
import { apiErrorToFieldErrors, apiErrorToMessage } from '@shared/api/error'
import { useToast } from '@shared/ui/toast'
import CustomFieldsEditor from '../../ui/CustomFieldsEditor'
import { CampoIcon } from '../../ui/campo'
import { ChoiceChips, FieldLabel } from '../contracts/ContractFormParts'
import type { MtTarget, PlanRow } from '../../pages/maintenanceTypes'
import PlanDevicePicker from './PlanDevicePicker'
import { usePublicSettings } from '../settings/publicSettings'
import { scheduleText } from './mtModel'
import { fetchAll } from '../../api/fetchAll'
import { TARGET_LABEL } from '../assets/groupLabels'

type Customer = { id: number; name: string; display_name?: string | null }
type Lookup = { id: number; label: string; is_hw?: boolean }
type Form = {
  /** Cosa copre il piano (spec 2026-11-22): si sceglie solo in creazione. */
  target: MtTarget
  /** Device scelti (solo piani Device nuovi: poi si gestiscono dalla finestra del piano). */
  devices: number[]
  customer: number | null
  /** Area del piano ('' = senza area). */
  area: number | ''
  inventory_types: number[]
  title: string
  schedule_type: 'interval' | 'fixed_date'
  interval_value: number | ''
  interval_unit: 'days' | 'weeks' | 'months' | 'years'
  fixed_month: number | ''
  fixed_day: number | ''
  next_due_date: string
  auto: boolean
  alert_days_before: number | ''
  is_active: boolean
  notes: string
  custom_fields: Record<string, unknown>
}
type Props = { open: boolean; plan: PlanRow | null; customers: Customer[]; onClose: () => void; onSaved: (id: number) => void
  /** Aree selezionabili e area del proprio profilo (proposta per i piani nuovi). */
  areas?: { id: number; label: string }[]; myArea?: number | null
  /** Lato proposto per un piano nuovo (quello scelto nella pagina). */
  defaultTarget?: MtTarget }

const EMPTY: Form = { target: 'inventory', devices: [], customer: null, area: '', inventory_types: [], title: '', schedule_type: 'interval', interval_value: 1, interval_unit: 'years', fixed_month: '', fixed_day: '', next_due_date: '', auto: true, alert_days_before: 14, is_active: true, notes: '', custom_fields: {} }
const MONTHS = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre']
const UNITS: { value: Form['interval_unit']; label: string }[] = [{ value: 'days', label: 'giorni' }, { value: 'weeks', label: 'settimane' }, { value: 'months', label: 'mesi' }, { value: 'years', label: 'anni' }]
const err = (t?: string) => (t ? <Typography sx={{ mt: 0.5, fontSize: 11.5, color: 'error.main' }}>{t}</Typography> : null)

function fromPlan(p: PlanRow): Form {
  return {
    target: p.target === 'device' ? 'device' : 'inventory', devices: [],
    customer: p.customer, area: p.area ?? '', inventory_types: p.inventory_types ?? [], title: p.title ?? '',
    schedule_type: p.schedule_type === 'fixed_date' ? 'fixed_date' : 'interval',
    interval_value: p.interval_value ?? '', interval_unit: (p.interval_unit as Form['interval_unit']) ?? 'months',
    fixed_month: p.fixed_month ?? '', fixed_day: p.fixed_day ?? '', next_due_date: p.next_due_date ?? '', auto: false,
    alert_days_before: p.alert_days_before ?? 14, is_active: p.is_active ?? true, notes: p.notes ?? '',
    custom_fields: (p.custom_fields as Record<string, unknown>) ?? {},
  }
}

/** Crea o modifica un piano di manutenzione (stile "Campo sterile"). */
/** Interventi l'anno per oggetto: «2 interventi l'anno», «1 ogni 2 anni». */
function perYearText(f: Pick<Form, 'schedule_type' | 'interval_value' | 'interval_unit'>): string {
  if (f.schedule_type === 'fixed_date') return "1 intervento l'anno"
  const n = Number(f.interval_value)
  if (!n) return ''
  if (f.interval_unit === 'years') return n === 1 ? "1 intervento l'anno" : `1 intervento ogni ${n} anni`
  const per = f.interval_unit === 'months' ? 12 / n : f.interval_unit === 'weeks' ? 52 / n : 365 / n
  const k = Math.max(1, Math.round(per))
  return `${Number.isInteger(per) ? '' : 'circa '}${k} ${k === 1 ? 'intervento' : 'interventi'} l'anno`
}

const KINDS: { value: MtTarget; icon: 'server' | 'activity'; title: string; kind: string; desc: string }[] = [
  { value: 'inventory', icon: 'server', title: TARGET_LABEL.inventory, kind: 'Inventari per tipo', desc: 'Vale per tutti gli inventari del cliente dei tipi scelti, anche quelli aggiunti dopo.' },
  { value: 'device', icon: 'activity', title: TARGET_LABEL.device, kind: 'Scelti uno per uno', desc: "Solo i device seguiti del cliente. Il numero di interventi l'anno lo dà la cadenza." },
]

export default function PlanDialog({ open, plan, customers, onClose, onSaved, areas = [], myArea = null, defaultTarget = 'inventory' }: Props) {
  const toast = useToast()
  const theme = useTheme()
  const narrow = useMediaQuery(theme.breakpoints.down('sm'))
  const [f, setF] = React.useState<Form>(EMPTY)
  const [types, setTypes] = React.useState<Lookup[]>([])
  const [errors, setErrors] = React.useState<Record<string, string>>({})
  const [saving, setSaving] = React.useState(false)
  const [computing, setComputing] = React.useState(false)
  const set = <K extends keyof Form>(k: K, v: Form[K]) => { setF((x) => ({ ...x, [k]: v })); setErrors((e) => (e[k] ? { ...e, [k]: '' } : e)) }

  // Avviso proposto dalle Impostazioni di Archie (spec 2026-11-23); se arriva dopo l'apertura e
  // l'avviso non è stato toccato, si aggiorna.
  const pubAlert = usePublicSettings().maintenance_default_alert_days
  const appliedAlert = React.useRef(pubAlert)
  React.useEffect(() => {
    if (!open || plan) return
    const prev = appliedAlert.current
    appliedAlert.current = pubAlert
    setF((x) => (x.alert_days_before === prev ? { ...x, alert_days_before: pubAlert } : x))
  }, [pubAlert, open, plan])

  React.useEffect(() => {
    if (!open) return
    // Un piano nuovo parte con l'area del proprio profilo (come le issue).
    setF(plan ? fromPlan(plan) : { ...EMPTY, target: defaultTarget, area: myArea ?? '', alert_days_before: appliedAlert.current }); setErrors({})
    // Tutti i tipi: si propongono quelli hardware, ma restano visibili quelli già nel piano.
    fetchAll<(typeof types)[number]>('/inventory-types/', { ordering: 'label' })
      .then(setTypes).catch(() => {})
  }, [open, plan, myArea, defaultTarget])

  // Prossima scadenza calcolata dal backend sulla base della cadenza.
  const schedKey = `${f.schedule_type}|${f.interval_value}|${f.interval_unit}|${f.fixed_month}|${f.fixed_day}`
  React.useEffect(() => {
    if (!open || !f.auto) return
    const params: Record<string, unknown> = { schedule_type: f.schedule_type }
    if (f.schedule_type === 'interval') { if (!f.interval_value) return; params.interval_value = f.interval_value; params.interval_unit = f.interval_unit }
    else { if (!f.fixed_month || !f.fixed_day) return; params.fixed_month = f.fixed_month; params.fixed_day = f.fixed_day }
    let alive = true
    setComputing(true)
    api.get<{ next_due_date: string }>('/maintenance-plans/compute-due-date/', { params })
      .then((r) => { if (alive && r.data.next_due_date) setF((x) => ({ ...x, next_due_date: r.data.next_due_date })) })
      .catch(() => {}).finally(() => setComputing(false))
    return () => { alive = false; setComputing(false) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schedKey, f.auto, open])

  const save = async () => {
    const e: Record<string, string> = {}
    if (!f.customer) e.customer = 'Scegli il cliente.'
    if (!f.title.trim()) e.title = 'Serve un titolo.'
    const dev = f.target === 'device'
    if (!dev && !f.inventory_types.length) e.inventory_types = 'Scegli almeno un tipo di inventario.'
    if (dev && !plan && !f.devices.length) e.devices = 'Scegli almeno un device.'
    if (f.schedule_type === 'interval' && !f.interval_value) e.interval_value = 'Indica ogni quanto.'
    if (f.schedule_type === 'fixed_date' && (!f.fixed_month || !f.fixed_day)) e.fixed_day = 'Indica giorno e mese.'
    if (!f.next_due_date) e.next_due_date = 'Indica la prossima scadenza.'
    if (Object.keys(e).length) { setErrors(e); return }
    const payload = {
      ...(plan ? {} : { target: f.target }),
      ...(dev ? {} : { inventory_types: f.inventory_types }),
      customer: f.customer, area: f.area === '' ? null : f.area, title: f.title.trim(), schedule_type: f.schedule_type,
      interval_value: f.schedule_type === 'interval' ? Number(f.interval_value) || null : null,
      interval_unit: f.schedule_type === 'interval' ? f.interval_unit : null,
      fixed_month: f.schedule_type === 'fixed_date' ? Number(f.fixed_month) || null : null,
      fixed_day: f.schedule_type === 'fixed_date' ? Number(f.fixed_day) || null : null,
      next_due_date: f.next_due_date, alert_days_before: Number(f.alert_days_before) || 14, is_active: f.is_active,
      notes: f.notes.trim() || null, custom_fields: Object.keys(f.custom_fields).length ? f.custom_fields : null,
    }
    setSaving(true)
    try {
      const r = plan ? await api.patch<PlanRow>(`/maintenance-plans/${plan.id}/`, payload) : await api.post<PlanRow>('/maintenance-plans/', payload)
      if (!plan && dev) {
        // I device del piano nuovo: uno per uno, come «Aggiungi device» nella finestra del piano.
        const res = await Promise.allSettled(f.devices.map((device) => api.post('/maintenance-plan-devices/', { plan: r.data.id, device })))
        const ko = res.filter((x) => x.status === 'rejected').length
        if (ko) toast.warning(`Piano creato, ma ${ko} device non sono stati aggiunti: riprova dalla finestra del piano.`)
        else toast.success(`Piano creato con ${f.devices.length} device`)
      } else toast.success(plan ? 'Piano aggiornato' : 'Piano creato')
      onSaved(r.data.id)
    } catch (ex) {
      const fe = apiErrorToFieldErrors(ex)
      if (Object.keys(fe).length) { setErrors(fe); toast.error(fe._error || 'Controlla i campi.') } else toast.error(apiErrorToMessage(ex))
    } finally { setSaving(false) }
  }

  const custLabel = (c: Customer) => c.display_name || c.name
  const preview = f.schedule_type === 'interval' ? (f.interval_value ? scheduleText({ schedule_type: 'interval', interval_value: Number(f.interval_value), interval_unit: f.interval_unit }) : '') : f.fixed_day && f.fixed_month ? scheduleText({ schedule_type: 'fixed_date', fixed_month: Number(f.fixed_month), fixed_day: Number(f.fixed_day) }) : ''

  return (
    <Dialog open={open} onClose={saving ? undefined : onClose} fullScreen={narrow} aria-labelledby="pl-title"
      slotProps={{ paper: { sx: { width: 640, maxWidth: narrow ? '100vw' : 'calc(100vw - 32px)', maxHeight: narrow ? '100vh' : 'calc(100vh - 32px)', display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRadius: narrow ? 0 : '12px' } } }}>
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5, p: '16px 18px 12px', borderBottom: '1px solid', borderColor: 'divider' }}>
        <Box sx={{ flex: 1 }}>
          <Typography component="h2" id="pl-title" sx={{ fontSize: 16, fontWeight: 650 }}>{plan ? 'Modifica piano' : 'Nuovo piano'}</Typography>
          <Typography sx={{ fontSize: 12, color: 'text.secondary', mt: 0.25 }}>{f.target === 'device' ? 'Il piano copre i device scelti del cliente; la data del singolo device si può spostare dopo.' : 'Il piano copre tutti gli inventari attivi del cliente dei tipi scelti.'}</Typography>
        </Box>
        <IconButton size="small" aria-label="Chiudi" onClick={onClose} disabled={saving} sx={{ mt: -0.5, mr: -0.75 }}><CampoIcon name="x" size={16} /></IconButton>
      </Box>

      <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', p: '16px 18px 18px', display: 'grid', gap: 1.75, alignContent: 'start' }}>
        {plan ? null : (
          <Box>
            <FieldLabel>Cosa copre</FieldLabel>
            <Box role="radiogroup" aria-label="Cosa copre" sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1.25 }}>
              {KINDS.map((k) => {
                const on = f.target === k.value
                return (
                  <ButtonBase key={k.value} role="radio" aria-checked={on} onClick={() => setF((x) => ({ ...x, target: k.value }))} sx={{
                    display: 'grid', gridTemplateColumns: '34px 1fr', gap: 1.5, alignItems: 'start', textAlign: 'left', p: '12px 14px', borderRadius: '10px',
                    border: '1px solid', borderColor: on ? 'archie.fieldLine' : 'divider', bgcolor: on ? 'archie.field' : 'background.paper',
                    boxShadow: (t) => (on ? `inset 0 0 0 1px ${t.palette.archie.fieldLine}` : 'none'),
                    '&:hover': { borderColor: on ? 'archie.fieldLine' : 'archie.borderStrong' },
                    '&.Mui-focusVisible': { boxShadow: (t) => t.palette.archie.focusRing },
                  }}>
                    <Box sx={{ width: 34, height: 34, borderRadius: '8px', display: 'grid', placeItems: 'center', bgcolor: on ? 'background.paper' : 'archie.neutralBg', color: on ? 'primary.main' : 'text.secondary' }}><CampoIcon name={k.icon} size={17} /></Box>
                    <Box>
                      <Typography sx={{ fontWeight: 650, fontSize: 13.5 }}>{k.title}</Typography>
                      <Typography sx={{ fontSize: 12.5 }}>{k.kind}</Typography>
                      <Typography sx={{ fontSize: 12, color: 'text.secondary', mt: 0.5, lineHeight: 1.4 }}>{k.desc}</Typography>
                    </Box>
                  </ButtonBase>
                )
              })}
            </Box>
          </Box>
        )}
        <Box>
          <FieldLabel required htmlFor="pl-cust">Cliente</FieldLabel>
          <Autocomplete id="pl-cust" size="small" options={customers} value={customers.find((c) => c.id === f.customer) ?? null}
            onChange={(_e, c) => { set('customer', c?.id ?? null); setF((x) => ({ ...x, devices: [] })) }} getOptionLabel={custLabel} isOptionEqualToValue={(a, b) => a.id === b.id} noOptionsText="Nessun cliente"
            renderInput={(p) => <TextField {...p} placeholder="Cerca il cliente…" error={Boolean(errors.customer)} />} />
          {err(errors.customer)}
        </Box>
        {areas.length ? (
          <Box>
            <FieldLabel htmlFor="pl-area">Area</FieldLabel>
            <TextField id="pl-area" select size="small" fullWidth value={f.area === '' ? '' : String(f.area)} onChange={(e) => set('area', e.target.value === '' ? '' : Number(e.target.value))}
              slotProps={{ select: { displayEmpty: true } }}>
              <MenuItem value=""><em>Senza area</em></MenuItem>
              {areas.map((a) => <MenuItem key={a.id} value={String(a.id)}>{a.label}</MenuItem>)}
            </TextField>
            <Typography sx={{ mt: 0.5, fontSize: 11.5, color: 'text.secondary' }}>Lo vedono e lo modificano i membri dell'area; senza area tutti.</Typography>
          </Box>
        ) : null}
        <Box>
          <FieldLabel required htmlFor="pl-title-in">Titolo</FieldLabel>
          <TextField id="pl-title-in" size="small" fullWidth value={f.title} onChange={(e) => set('title', e.target.value)} placeholder="es. Verifica sicurezza elettrica" error={Boolean(errors.title)} />
          {err(errors.title)}
        </Box>
        {f.target === 'inventory' ? <Box>
          <FieldLabel required htmlFor="pl-types">Tipi di inventario coperti</FieldLabel>
          <Autocomplete id="pl-types" multiple size="small" options={types.filter((t) => t.is_hw || f.inventory_types.includes(t.id))} value={types.filter((t) => f.inventory_types.includes(t.id))}
            onChange={(_e, v) => set('inventory_types', v.map((t) => t.id))} getOptionLabel={(t) => t.label} isOptionEqualToValue={(a, b) => a.id === b.id} disableCloseOnSelect
            renderInput={(p) => <TextField {...p} placeholder={f.inventory_types.length ? '' : 'Workstation, Storage, PACS…'} error={Boolean(errors.inventory_types)} />} />
          {err(errors.inventory_types)}
        </Box> : null}

        <Box>
          <FieldLabel>Cadenza</FieldLabel>
          <ChoiceChips label="Cadenza" value={f.schedule_type} onChange={(v) => set('schedule_type', v)}
            options={[{ value: 'interval', label: 'A intervallo', icon: <CampoIcon name="restore" size={13} /> }, { value: 'fixed_date', label: 'A data fissa', icon: <CampoIcon name="calendar" size={13} /> }]} />
        </Box>
        {f.schedule_type === 'interval' ? (
          <Box sx={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: 1.25, alignItems: 'start' }}>
            <Box>
              <FieldLabel required htmlFor="pl-every">Ogni</FieldLabel>
              <TextField id="pl-every" size="small" type="number" fullWidth value={f.interval_value} onChange={(e) => set('interval_value', e.target.value === '' ? '' : Number(e.target.value))} slotProps={{ htmlInput: { min: 1 } }} error={Boolean(errors.interval_value)} />
            </Box>
            <Box>
              <FieldLabel htmlFor="pl-unit">Unità</FieldLabel>
              <TextField id="pl-unit" select size="small" fullWidth value={f.interval_unit} onChange={(e) => set('interval_unit', e.target.value as Form['interval_unit'])} slotProps={{ select: { SelectDisplayProps: { 'aria-label': 'Unità' } as React.HTMLAttributes<HTMLDivElement> } }}>
                {UNITS.map((u) => <MenuItem key={u.value} value={u.value}>{u.label}</MenuItem>)}
              </TextField>
            </Box>
            {err(errors.interval_value)}
          </Box>
        ) : (
          <Box sx={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: 1.25, alignItems: 'start' }}>
            <Box>
              <FieldLabel required htmlFor="pl-day">Giorno</FieldLabel>
              <TextField id="pl-day" size="small" type="number" fullWidth value={f.fixed_day} onChange={(e) => set('fixed_day', e.target.value === '' ? '' : Number(e.target.value))} slotProps={{ htmlInput: { min: 1, max: 31 } }} error={Boolean(errors.fixed_day)} />
            </Box>
            <Box>
              <FieldLabel required htmlFor="pl-month">Mese</FieldLabel>
              <TextField id="pl-month" select size="small" fullWidth value={f.fixed_month} onChange={(e) => set('fixed_month', Number(e.target.value))} error={Boolean(errors.fixed_day)} slotProps={{ select: { displayEmpty: true } }}>
                <MenuItem value="">Scegli il mese…</MenuItem>
                {MONTHS.map((m, i) => <MenuItem key={m} value={i + 1}>{m}</MenuItem>)}
              </TextField>
            </Box>
            {err(errors.fixed_day)}
          </Box>
        )}

        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1.25, alignItems: 'start' }}>
          <Box>
            <FieldLabel required htmlFor="pl-due">Prossima scadenza</FieldLabel>
            <TextField id="pl-due" size="small" type="date" fullWidth value={f.next_due_date} disabled={f.auto && computing}
              onChange={(e) => setF((x) => ({ ...x, next_due_date: e.target.value, auto: false }))} error={Boolean(errors.next_due_date)} />
            {errors.next_due_date ? err(errors.next_due_date) : <Typography sx={{ mt: 0.5, fontSize: 11.5, color: 'text.secondary' }}>{f.auto ? `Calcolata dalla cadenza${preview ? ` (${preview.toLowerCase()})` : ''}` : 'Scelta a mano'}</Typography>}
          </Box>
          <Box>
            <FieldLabel htmlFor="pl-alert">Avviso</FieldLabel>
            <TextField id="pl-alert" size="small" type="number" fullWidth value={f.alert_days_before} onChange={(e) => set('alert_days_before', e.target.value === '' ? '' : Number(e.target.value))}
              slotProps={{ htmlInput: { min: 0 }, input: { endAdornment: <Typography component="span" sx={{ fontSize: 12, color: 'text.secondary', whiteSpace: 'nowrap' }}>giorni prima</Typography> } }} />
          </Box>
        </Box>
        {perYearText(f) ? (
          <Box sx={{ display: 'flex', gap: 1.25, alignItems: 'flex-start', p: '10px 12px', borderRadius: '8px', bgcolor: 'archie.surface2', color: 'text.secondary', fontSize: 12.5, lineHeight: 1.45 }}>
            <Box sx={{ color: 'primary.main', mt: '2px', display: 'flex' }}><CampoIcon name="calendar" size={15} /></Box>
            <span><Box component="b" sx={{ color: 'text.primary' }}>{perYearText(f)}</Box> per ogni {f.target === 'device' ? 'device' : 'inventario'}. Se il cliente chiede un'altra data, la sposti sulla singola scadenza: il calendario del piano non cambia.</span>
          </Box>
        ) : null}
        {f.target === 'device' && !plan ? (
          <PlanDevicePicker customerId={f.customer} value={f.devices} onChange={(v) => set('devices', v)} error={errors.devices} />
        ) : null}
        <Box sx={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
          <Box component="label" sx={{ display: 'flex', alignItems: 'center', gap: 1, cursor: 'pointer' }}>
            <Switch size="small" checked={f.auto} onChange={(e) => setF((x) => ({ ...x, auto: e.target.checked }))} />
            <Typography sx={{ fontSize: 13 }}>Calcola la scadenza dalla cadenza</Typography>
          </Box>
          <Box component="label" sx={{ display: 'flex', alignItems: 'center', gap: 1, cursor: 'pointer' }}>
            <Switch size="small" checked={f.is_active} onChange={(e) => set('is_active', e.target.checked)} />
            <Typography sx={{ fontSize: 13 }}>Piano attivo</Typography>
          </Box>
        </Box>
        <Box>
          <FieldLabel optional htmlFor="pl-notes">Note</FieldLabel>
          <TextField id="pl-notes" size="small" fullWidth multiline minRows={2} value={f.notes} onChange={(e) => set('notes', e.target.value)} />
        </Box>
        <CustomFieldsEditor entity="maintenance_plan" value={f.custom_fields as Record<string, never>} onChange={(v) => set('custom_fields', v)}
          errors={Object.fromEntries(Object.entries(errors).filter(([k]) => k.startsWith('custom_fields.')).map(([k, v]) => [k.slice('custom_fields.'.length), v]))}
          formError={errors.custom_fields}
          onClearFieldError={(key) => setErrors((prev) => { const n = { ...prev }; delete n.custom_fields; delete n[`custom_fields.${key}`]; return n })} />
      </Box>

      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, p: '12px 18px', borderTop: '1px solid', borderColor: 'divider', bgcolor: 'archie.surface2' }}>
        <Typography sx={{ fontSize: 12, color: 'text.secondary' }}><Box component="span" sx={{ color: 'error.main' }}>*</Box> obbligatori</Typography>
        <Box sx={{ flex: 1 }} />
        <Button color="inherit" onClick={onClose} disabled={saving}>Annulla</Button>
        <Button variant="contained" startIcon={<CheckIcon />} disabled={saving || computing} onClick={() => void save()}>{saving ? 'Salvataggio…' : plan ? 'Salva modifiche' : 'Crea piano'}</Button>
      </Box>
    </Dialog>
  )
}
