import { apiErrorToMessage, getApiErrorFieldErrors } from '@shared/api/error'

export type SendError = { kind: 'network' } | { kind: 'fields'; lines: string[] } | { kind: 'other'; message: string }

/** Nomi dei campi del server, per gli errori di validazione sul riepilogo. */
const FIELD_LABEL: Record<string, string> = {
  plan: 'Piano', inventory: 'Inventario', device: 'Device', performed_at: "Data dell'intervento", result: 'Esito', tech: 'Tecnico',
  company: 'Intestazione', intervention_type: 'Tipo di intervento', request_text: 'Richiesta', request_date: 'Data richiesta',
  work_done: 'Lavoro eseguito', instruments: 'Strumenti', spare_parts: 'Ricambi', place: 'Luogo', place_other: 'Luogo',
  start_time: 'Inizio lavoro', end_time: 'Fine lavoro', hours_text: 'Ore', km: 'Km', customer_signer_name: 'Nome di chi firma',
  tech_signature: 'Firma del tecnico', customer_signature: 'Firma del cliente', client_uuid: 'Rapportino', device_text: 'Apparecchio',
}

export function sendErrorOf(e: unknown): SendError {
  const status = (e as { response?: { status?: number } })?.response?.status
  if (!status) return { kind: 'network' }
  if (status === 400) {
    const fields = Object.entries(getApiErrorFieldErrors(e)).filter(([k]) => k !== '_error')
    if (fields.length) {
      return { kind: 'fields', lines: fields.map(([k, v]) => (k === 'non_field_errors' ? v : `${FIELD_LABEL[k.split('.')[0]] ?? k}: ${v}`)) }
    }
  }
  return { kind: 'other', message: apiErrorToMessage(e) }
}

