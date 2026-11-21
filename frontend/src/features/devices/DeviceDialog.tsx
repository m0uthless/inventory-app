import * as React from 'react'
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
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

type SiteOption = { id: number; name?: string | null; display_name?: string | null }
type CustomerOption = { id: number; name: string; display_name?: string | null }

const asId = (v: unknown): number | '' => {
  const s = String(v ?? '')
  return s === '' ? '' : Number(s)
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

  const set = <K extends keyof DeviceBaseForm>(key: K, value: DeviceBaseForm[K]) =>
    setForm((f) => ({ ...f, [key]: value }))

  const selectField = (
    key: 'site' | 'type' | 'status' | 'manufacturer',
    label: string,
    options: { id: number; label: string }[],
    required: boolean,
  ) => (
    <TextField
      select
      size="small"
      fullWidth
      required={required}
      label={label}
      data-testid={`dev-${key}`}
      value={form[key]}
      onChange={(e) => set(key, asId(e.target.value))}
      error={Boolean(errors[key])}
      helperText={errors[key] || ''}
      disabled={loading}
    >
      {!required ? (
        <MenuItem value="">
          <em>Nessuno</em>
        </MenuItem>
      ) : null}
      {options.map((o) => (
        <MenuItem key={o.id} value={o.id}>
          {o.label}
        </MenuItem>
      ))}
    </TextField>
  )

  return (
    <Dialog open={open} onClose={saving ? undefined : onClose} fullWidth maxWidth="sm">
      <DialogTitle>{mode === 'create' ? 'Nuovo device' : 'Modifica device'}</DialogTitle>
      <DialogContent dividers>
        {errors._error || errors.non_field_errors || (errors.customer && fixedCustomer != null) ? (
          <Typography variant="body2" color="error" sx={{ mb: 1 }}>
            {errors._error || errors.non_field_errors || errors.customer}
          </Typography>
        ) : null}
        <Alert severity="info" sx={{ mb: 2, fontSize: 13 }}>
          Numero di inventario, IP, AE Title, VLAN, WiFi e RIS/PACS si gestiscono dal Portal.
        </Alert>
        <Stack spacing={1.5}>
          {fixedCustomer == null && mode === 'create' ? (
            <TextField select size="small" fullWidth required label="Cliente" data-testid="dev-customer" value={pickedCustomer}
              onChange={(e) => { setPickedCustomer(asId(e.target.value)); set('site', '') }} error={Boolean(errors.customer)} helperText={errors.customer || ''}>
              {customers.map((c) => <MenuItem key={c.id} value={c.id}>{c.display_name || c.name}</MenuItem>)}
            </TextField>
          ) : null}
          {selectField(
            'site',
            'Sito',
            sites.map((s) => ({ id: s.id, label: s.display_name || s.name || `Sito #${s.id}` })),
            true,
          )}
          <TextField
            select
            size="small"
            fullWidth
            required
            label="Vendor"
            data-testid="dev-vendor"
            value={form.vendor}
            onChange={(e) => set('vendor', e.target.value)}
            error={Boolean(errors.vendor)}
            helperText={errors.vendor || 'Chi segue il device: senza vendor il device non compare in Archie.'}
            disabled={loading}
          >
            {[...vendors, ...(form.vendor && !vendors.includes(form.vendor) ? [form.vendor] : [])].map((v) => (
              <MenuItem key={v} value={v}>
                {vendors.includes(v) ? v : `${v} (non più nell'elenco)`}
              </MenuItem>
            ))}
          </TextField>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
            {selectField('type', 'Tipo', types.map((t) => ({ id: t.id, label: t.name })), true)}
            {selectField('status', 'Stato', statuses.map((t) => ({ id: t.id, label: t.name })), true)}
          </Stack>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
            {selectField('manufacturer', 'Produttore', manufacturers.map((t) => ({ id: t.id, label: t.name })), false)}
            <TextField
              size="small"
              fullWidth
              label="Modello"
              value={form.model}
              onChange={(e) => set('model', e.target.value)}
              error={Boolean(errors.model)}
              helperText={errors.model || ''}
              disabled={loading}
            />
          </Stack>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
            <TextField
              size="small"
              fullWidth
              label="Numero seriale"
              value={form.serial_number}
              onChange={(e) => set('serial_number', e.target.value)}
              error={Boolean(errors.serial_number)}
              helperText={errors.serial_number || ''}
              disabled={loading}
            />
          </Stack>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
            {(['reparto', 'room', 'location'] as const).map((k) => (
              <TextField
                key={k}
                size="small"
                fullWidth
                label={{ reparto: 'Reparto', room: 'Stanza/Sala', location: 'Posizione' }[k]}
                value={form[k]}
                onChange={(e) => set(k, e.target.value)}
                error={Boolean(errors[k])}
                helperText={errors[k] || ''}
                disabled={loading}
              />
            ))}
          </Stack>
          <TextField
            size="small"
            fullWidth
            multiline
            minRows={2}
            label="Note"
            value={form.note}
            onChange={(e) => set('note', e.target.value)}
            error={Boolean(errors.note)}
            helperText={errors.note || ''}
            disabled={loading}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>
          Annulla
        </Button>
        <Button variant="contained" onClick={() => void save()} disabled={saving || loading}>
          Salva
        </Button>
      </DialogActions>
    </Dialog>
  )
}
