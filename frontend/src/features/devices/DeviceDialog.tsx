import * as React from 'react'
import { Typography } from '@mui/material'
import ApartmentOutlinedIcon from '@mui/icons-material/ApartmentOutlined'
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined'
import FlagOutlinedIcon from '@mui/icons-material/FlagOutlined'
import CategoryOutlinedIcon from '@mui/icons-material/CategoryOutlined'
import FactoryOutlinedIcon from '@mui/icons-material/FactoryOutlined'
import HandshakeOutlinedIcon from '@mui/icons-material/HandshakeOutlined'
import QrCode2RoundedIcon from '@mui/icons-material/QrCode2Rounded'
import MeetingRoomOutlinedIcon from '@mui/icons-material/MeetingRoomOutlined'
import { api } from '@shared/api/client'
import { apiErrorToFormFeedback, apiErrorToMessage } from '@shared/api/error'
import { useToast } from '@shared/ui/toast'
import { buildDevicePayload } from './devicePayload'
import {
  EMPTY_DEVICE_FORM,
  deviceToForm,
  type DeviceBaseForm,
  type DeviceDetail,
  type DeviceListItem,
  type DeviceLookup,
} from './types'
import { fetchAll } from '../../api/fetchAll'
import { CampoIcon, QuickField, QuickFields, QuickForm, SelectPill, TextPill } from '../../ui/campo'

type SiteOption = { id: number; name?: string | null; display_name?: string | null }
type CustomerOption = { id: number; name: string; display_name?: string | null }

const FIELD_LABEL: Record<string, string> = {
  customer: 'Cliente', site: 'Sito', vendor: 'Vendor', type: 'Tipo', status: 'Stato', manufacturer: 'Produttore', model: 'Modello',
  serial_number: 'Seriale', reparto: 'Reparto', room: 'Stanza/Sala', location: 'Posizione', note: 'Note',
}

export type DeviceDialogProps = {
  open: boolean
  /** Cliente del device; se manca (pagina Device) il cliente si sceglie nel modulo. */
  customerId?: number | null
  /** Se presente il dialog è in modifica (PATCH), altrimenti in creazione (POST). */
  device?: Pick<DeviceListItem, 'id'> | null
  onClose: () => void
  onSaved: (device: DeviceDetail) => void
}

/**
 * Creazione/modifica di un device da Archie: i campi di DEVICE_BASE_FIELDS, con il
 * vendor obbligatorio (senza, il device non esiste in Archie). Inventario, IP,
 * AE Title e i flag VLAN/DoseSR/WiFi/RIS-PACS restano gestiti dal Portal.
 */
export default function DeviceDialog({ open, customerId: fixedCustomer = null, device, onClose, onSaved }: DeviceDialogProps) {
  const toast = useToast()
  const mode: 'create' | 'edit' = device ? 'edit' : 'create'
  const deviceId = device?.id ?? null

  const [form, setForm] = React.useState<DeviceBaseForm>(EMPTY_DEVICE_FORM)
  const [errors, setErrors] = React.useState<Record<string, string>>({})
  const [saving, setSaving] = React.useState(false)
  const [loading, setLoading] = React.useState(false)

  const [sites, setSites] = React.useState<SiteOption[]>([])
  const [types, setTypes] = React.useState<DeviceLookup[]>([])
  const [statuses, setStatuses] = React.useState<DeviceLookup[]>([])
  const [manufacturers, setManufacturers] = React.useState<DeviceLookup[]>([])
  const [vendors, setVendors] = React.useState<string[]>([])
  const [customers, setCustomers] = React.useState<CustomerOption[]>([])
  const [pickedCustomer, setPickedCustomer] = React.useState<number | ''>('')
  const customerId = fixedCustomer ?? (pickedCustomer === '' ? null : pickedCustomer)

  React.useEffect(() => {
    if (!open || fixedCustomer != null) return
    setPickedCustomer('')
    fetchAll<CustomerOption>('/customers/', { ordering: 'name' }).then(setCustomers).catch((e) => toast.error(apiErrorToMessage(e)))
  }, [open, fixedCustomer, toast])

  React.useEffect(() => {
    if (!open) return
    let cancelled = false
    setErrors({})
    setForm(EMPTY_DEVICE_FORM)
    setLoading(true)

    const lookups = Promise.all([
      customerId != null ? fetchAll<SiteOption>('/sites/', { customer: customerId, ordering: 'name' }) : Promise.resolve([] as SiteOption[]),
      fetchAll<DeviceLookup>('/device-types/'),
      fetchAll<DeviceLookup>('/device-statuses/'),
      fetchAll<DeviceLookup>('/device-manufacturers/'),
      api.get<string[]>('/vendors/').then((r) => (Array.isArray(r.data) ? r.data : [])),
    ]).then(([s, t, st, m, v]) => {
      if (cancelled) return
      setSites(s)
      setTypes(t)
      setStatuses(st)
      setManufacturers(m)
      setVendors(v)
    })

    const detail =
      deviceId != null
        ? api.get<DeviceDetail>(`/devices/${deviceId}/`).then((r) => {
            if (!cancelled) setForm(deviceToForm(r.data))
          })
        : Promise.resolve()

    Promise.all([lookups, detail])
      .catch((e) => {
        if (!cancelled) toast.error(apiErrorToMessage(e))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [open, customerId, deviceId, toast])

  const save = async () => {
    if (saving) return
    const missing: Record<string, string> = {}
    if (customerId == null) missing.customer = 'Scegli il cliente.'
    if (form.site === '') missing.site = 'Campo obbligatorio.'
    if (form.type === '') missing.type = 'Campo obbligatorio.'
    if (form.status === '') missing.status = 'Campo obbligatorio.'
    if (!form.vendor.trim()) missing.vendor = 'Scegli il vendor.'
    if (Object.keys(missing).length) {
      setErrors(missing)
      return
    }

    setSaving(true)
    setErrors({})
    const payload = buildDevicePayload(form, mode, customerId as number)
    try {
      const res =
        mode === 'create'
          ? await api.post<DeviceDetail>('/devices/', payload)
          : await api.patch<DeviceDetail>(`/devices/${deviceId}/`, payload)
      toast.success(mode === 'create' ? 'Device creato.' : 'Device aggiornato.')
      onSaved(res.data)
    } catch (e) {
      const fb = apiErrorToFormFeedback(e)
      if (fb.hasFieldErrors) {
        setErrors(fb.fieldErrors)
        toast.warning(fb.message)
      } else {
        toast.error(fb.message)
      }
    } finally {
      setSaving(false)
    }
  }

  const set = <K extends keyof DeviceBaseForm>(key: K, value: DeviceBaseForm[K]) => {
    setForm((f) => ({ ...f, [key]: value }))
    if (errors[key]) setErrors((prev) => { const next = { ...prev }; delete next[key]; return next })
  }
  const toId = (v: string | number) => (v === '' ? '' : Number(v))

  const errs = Object.entries(errors)
    .filter(([, m]) => m)
    .map(([k, m]) => (FIELD_LABEL[k] ? `${FIELD_LABEL[k]}: ${m}` : String(m)))
  const vendorOptions = [...vendors, ...(form.vendor && !vendors.includes(form.vendor) ? [form.vendor] : [])]
  const moreFilled = Boolean(form.room.trim() || form.location.trim() || errors.room || errors.location)

  return (
    <QuickForm
      dialogLabel={mode === 'create' ? 'Nuovo device' : 'Modifica device'}
      open={open} onClose={onClose} mode={mode} saving={saving} canSubmit={!loading} onSubmit={() => void save()}
      crumb={{ icon: <CampoIcon name="activity" size={14} />, label: 'Device' }}
      submitLabel={mode === 'create' ? 'Crea device' : 'Salva modifiche'}
      title={{ value: form.model, onChange: (v) => set('model', v), placeholder: 'Modello, es. Ingenuity CT', label: 'Modello', error: errors.model }}
      description={{ value: form.note, onChange: (v) => set('note', v), placeholder: 'Note…', label: 'Note' }}
      footerStart={<Typography sx={{ fontSize: 12, color: 'text.secondary' }}>Inventario, IP, AE Title, VLAN, WiFi e RIS/PACS si gestiscono dal Portal.</Typography>}
      errors={errs}
      pills={
        <>
          {fixedCustomer == null && mode === 'create' ? (
            <SelectPill icon={<ApartmentOutlinedIcon />} placeholder="Cliente" value={pickedCustomer} error={Boolean(errors.customer)} required
              options={customers.map((c) => ({ value: c.id, label: c.display_name || c.name }))}
              onChange={(v) => { setPickedCustomer(toId(v)); set('site', '') }} />
          ) : null}
          <SelectPill icon={<PlaceOutlinedIcon />} placeholder="Sito" value={form.site} error={Boolean(errors.site)} required
            disabled={customerId == null} disabledHint="Scegli prima il cliente"
            options={sites.map((s) => ({ value: s.id, label: s.display_name || s.name || `Sito #${s.id}` }))}
            onChange={(v) => set('site', toId(v))} />
          <SelectPill icon={<HandshakeOutlinedIcon />} placeholder="Vendor" title="Vendor · chi segue il device" value={form.vendor} error={Boolean(errors.vendor)} required
            options={vendorOptions.map((v) => ({ value: v, label: v, sub: vendors.includes(v) ? undefined : 'non più nell\'elenco' }))}
            onChange={(v) => set('vendor', String(v))} />
          <SelectPill icon={<CategoryOutlinedIcon />} placeholder="Tipo" value={form.type} error={Boolean(errors.type)} required
            options={types.map((t) => ({ value: t.id, label: t.name }))} onChange={(v) => set('type', toId(v))} />
          <SelectPill icon={<FlagOutlinedIcon />} placeholder="Stato" value={form.status} error={Boolean(errors.status)} required
            options={statuses.map((t) => ({ value: t.id, label: t.name }))} onChange={(v) => set('status', toId(v))} />
          <SelectPill icon={<FactoryOutlinedIcon />} placeholder="Produttore" value={form.manufacturer} emptyLabel="Nessuno" error={Boolean(errors.manufacturer)}
            options={manufacturers.map((t) => ({ value: t.id, label: t.name }))} onChange={(v) => set('manufacturer', toId(v))} />
          <TextPill icon={<QrCode2RoundedIcon />} placeholder="Seriale" mono value={form.serial_number} onChange={(v) => set('serial_number', v)} error={Boolean(errors.serial_number)} />
          <TextPill icon={<MeetingRoomOutlinedIcon />} placeholder="Reparto" value={form.reparto} onChange={(v) => set('reparto', v)} error={Boolean(errors.reparto)} />
        </>
      }
      more={{
        hint: 'stanza e posizione', defaultOpen: moreFilled,
        children: (
          <QuickFields>
            <QuickField label="Stanza/Sala" value={form.room} onChange={(v) => set('room', v)} error={errors.room} />
            <QuickField label="Posizione" value={form.location} onChange={(v) => set('location', v)} error={errors.location} />
          </QuickFields>
        ),
      }}
    />
  )
}
