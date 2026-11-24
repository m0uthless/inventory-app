import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { TodoRow } from '../../../pages/maintenanceTypes'
import { todayIso } from '../mtModel'
import {
  clearDraft, computeHours, draftKey, lastChoices, loadDraft, newDraft, newPoDraft, poDraftErrors, poDraftKey, rememberChoices, saveDraft, toPayload, toPoPayload,
  type PoRequest,
} from './reportDraft'

const ROW: TodoRow = {
  target: 'inventory', plan_id: 7, plan_title: 'Verifica semestrale', plan_alert_days_before: 15,
  inventory_id: 12, inventory_name: 'PACS-01', customer_id: 3, customer_code: 'C3', customer_name: 'AUSL',
  next_due_date: '2026-11-10', schedule_type: 'interval',
}
const DEV_ROW: TodoRow = { ...ROW, target: 'device', inventory_id: undefined, inventory_name: undefined, device_id: 40, device_label: 'CT Philips' }

describe('reportDraft', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => vi.restoreAllMocks())

  it('newDraft: predefiniti del modulo', () => {
    const d = newDraft(ROW, 'medical_imaging', 4)
    expect(d).toMatchObject({
      plan: 7, inventory: 12, device: null, company: 'medical_imaging', tech: 4, result: 'ok',
      intervention_type: 'contract', place: 'on_site', place_other: '',
      request_text: 'Manutenzione programmata — Verifica semestrale', request_date: '2026-11-10',
      performed_at: todayIso(), work_done: '', instruments: [], spare_parts: [], km: null,
      customer_signer_name: '', start_time: '', end_time: '', hours_text: '',
    })
    expect(d.client_uuid).toMatch(/^[0-9a-f-]{36}$/)
    expect(newDraft(ROW, null, null).client_uuid).not.toBe(d.client_uuid)
    expect(d.due_date).toBe('2026-11-10')
    expect(newDraft(DEV_ROW, null, null)).toMatchObject({ inventory: null, device: 40, company: null, tech: null })
  })

  it('computeHours: ore e minuti, anche oltre mezzanotte', () => {
    expect(computeHours('08:00', '10:15')).toBe('2 h 15')
    expect(computeHours('23:30', '01:15')).toBe('1 h 45')
    expect(computeHours('09:00', '11:00')).toBe('2 h')
    expect(computeHours('09:00', '09:05')).toBe('0 h 05')
    expect(computeHours('', '10:00')).toBe('')
  })

  it('salva, ricarica e cancella la bozza per scadenza', () => {
    const key = draftKey(7, 'inventory', 12)
    expect(key).toBe('archie.mreport.7.inventory.12')
    expect(loadDraft(key)).toBeNull()
    const d = { ...newDraft(ROW, 'biotron', 4), work_done: 'Sostituito alimentatore' }
    saveDraft(key, d)
    expect(loadDraft(key)).toEqual(d)
    clearDraft(key)
    expect(loadDraft(key)).toBeNull()
  })

  it('una bozza illeggibile vale come nessuna bozza', () => {
    localStorage.setItem('archie.mreport.1.device.2', '{rotto')
    expect(loadDraft('archie.mreport.1.device.2')).toBeNull()
  })

  it('localStorage che lancia non rompe nulla', () => {
    const boom = () => { throw new Error('quota') }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(boom)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(boom)
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(boom)
    const key = draftKey(7, 'inventory', 12)
    expect(() => saveDraft(key, newDraft(ROW, null, null))).not.toThrow()
    expect(loadDraft(key)).toBeNull()
    expect(() => clearDraft(key)).not.toThrow()
    expect(() => rememberChoices('biotron', 4)).not.toThrow()
    expect(lastChoices()).toEqual({ company: null, tech: null })
  })

  it('ricorda ultima azienda e ultimo tecnico', () => {
    expect(lastChoices()).toEqual({ company: null, tech: null })
    rememberChoices('medical_imaging', 9)
    expect(localStorage.getItem('archie.mreport.company')).toBe('medical_imaging')
    expect(localStorage.getItem('archie.mreport.tech')).toBe('9')
    expect(lastChoices()).toEqual({ company: 'medical_imaging', tech: 9 })
    localStorage.setItem('archie.mreport.company', 'altro')
    expect(lastChoices().company).toBeNull()
  })

  it('toPayload: corpo dell\'API con le firme, righe vuote tolte', () => {
    const d = {
      ...newDraft(ROW, 'biotron', 4), work_done: 'Fatto', start_time: '08:00', end_time: '10:15', hours_text: '2 h 15', km: 30,
      instruments: [{ type: 'Multimetro', model: 'F87', serial: '1' }, { type: '', model: '', serial: '' }],
      spare_parts: ['Ventola', '  '], customer_signer_name: ' Mario Rossi ',
    }
    const p = toPayload(d, 'data:t', 'data:c')
    expect(p).toMatchObject({
      client_uuid: d.client_uuid, plan: 7, inventory: 12, company: 'biotron', tech: 4, result: 'ok',
      instruments: [{ type: 'Multimetro', model: 'F87', serial: '1' }], spare_parts: ['Ventola'],
      start_time: '08:00', end_time: '10:15', hours_text: '2 h 15', km: 30, customer_signer_name: 'Mario Rossi',
      tech_signature: 'data:t', customer_signature: 'data:c',
    })
    expect(p).not.toHaveProperty('device')
  })

  it('toPayload: niente strumenti per Medical Imaging, vuoti come null', () => {
    const d = { ...newDraft(DEV_ROW, 'medical_imaging', 4), instruments: [{ type: 'X', model: '', serial: '' }], request_date: '', place: 'other' as const, place_other: 'Magazzino' }
    const p = toPayload(d, 'a', 'b')
    expect(p).not.toHaveProperty('instruments')
    expect(p).not.toHaveProperty('inventory')
    expect(p).toMatchObject({ device: 40, request_date: null, start_time: null, end_time: null, place_other: 'Magazzino' })
    expect(toPayload({ ...d, place: 'on_site' }, 'a', 'b').place_other).toBe('')
  })
})

describe('rapportino di un PO', () => {
  const REQ: PoRequest = {
    id: 5, po_number: 'PO-2026-17', customer_name: 'AUSL Bologna', customer_address: 'Via Roma 1', description: 'Monitor guasto',
    requested_at: '2026-11-22T09:30:00+01:00', requested_by_name: 'Anna Verdi', kind: 'extra', assets: [{ label: 'PACS-01' }],
  }
  beforeEach(() => localStorage.clear())

  it('chiave della bozza separata da quella delle scadenze', () => {
    expect(poDraftKey(5)).toBe('archie.mreport.po.5')
    expect(poDraftKey(5)).not.toBe(draftKey(5, 'inventory', 5))
  })

  it('precompila dalla richiesta: extra = fuori garanzia, ordinario = contratto', () => {
    const d = newPoDraft(REQ, 'biotron')
    expect(d).toMatchObject({
      request_text: 'Monitor guasto', request_date: '2026-11-22', intervention_type: 'out_of_warranty', place: 'on_site',
      company: 'biotron', device_text: '', performed_at: todayIso(),
    })
    expect(newPoDraft({ ...REQ, kind: 'ordinario' }, null).intervention_type).toBe('contract')
  })

  it('«Apparecchio» obbligatorio, il tecnico no', () => {
    const d = newPoDraft(REQ, 'biotron')
    expect(poDraftErrors(d).device_text).toBeTruthy()
    expect(poDraftErrors(d).tech).toBeUndefined()
    expect(poDraftErrors({ ...d, device_text: ' PACS-01 ' }).device_text).toBeUndefined()
  })

  it('toPoPayload: device_text, niente plan/inventory/device/result/tech', () => {
    const d = { ...newPoDraft(REQ, 'biotron'), device_text: ' PACS-01 ', work_done: 'Fatto', customer_signer_name: 'Mario' }
    const p = toPoPayload(d, 'T', 'C')
    expect(p).toMatchObject({ client_uuid: d.client_uuid, device_text: 'PACS-01', company: 'biotron', tech_signature: 'T', customer_signature: 'C', performed_at: todayIso() })
    for (const k of ['plan', 'inventory', 'device', 'result', 'tech']) expect(p).not.toHaveProperty(k)
  })
})
