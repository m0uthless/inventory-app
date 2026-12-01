import { beforeEach, describe, expect, it, vi } from 'vitest'
import { generatePlanPdf } from './planPdf'
import { THEME_REGISTRY } from '../../theme/themeRegistry'
import type { PlanRow } from '../../pages/maintenanceTypes'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@shared/api/client', () => ({ api }))
const theme = THEME_REGISTRY.default.build('light')

describe('Report PDF di un piano Device', () => {
  let html = ''
  beforeEach(() => {
    html = ''
    api.get.mockReset()
    api.get.mockImplementation((u: string) => Promise.resolve({ data: { next: null, results:
      u === '/maintenance-plan-devices/' ? [{ id: 9, device: 41, device_label: 'TC Siemens SOMATOM', device_serial: '108341', device_type_label: 'TC', site_name: 'Ospedale Maggiore' }]
        : u === '/maintenance-events/' ? [{ id: 1, plan: 77, inventory: null, device: 41, performed_at: '2026-10-02', result: 'ok', tech_name: 'Luca Romano', notes: '' }]
          : [] } }))
    vi.spyOn(window, 'open').mockReturnValue({ document: { write: (h: string) => { html = h }, close: vi.fn() } } as unknown as Window)
  })

  it('elenca i device del piano con seriale e ultimo rapportino', async () => {
    const plan = { id: 77, customer: 5, title: 'Preventiva TC', target: 'device', schedule_type: 'interval', interval_value: 6, interval_unit: 'months', next_due_date: '2027-01-10', inventory_types: [], covered_count: 1 } as unknown as PlanRow
    await generatePlanPdf(plan, theme, vi.fn())
    expect(api.get).toHaveBeenCalledWith('/maintenance-plan-devices/', expect.objectContaining({ params: expect.objectContaining({ plan: 77 }) }))
    expect(html).toContain('TC Siemens SOMATOM')
    expect(html).toContain('108341')
    expect(html).toContain('Luca Romano')
    expect(html).toContain('<th>Seriale</th>')
  })
})
