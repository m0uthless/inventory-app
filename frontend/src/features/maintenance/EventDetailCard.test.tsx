import { fireEvent, render, screen } from '@testing-library/react'
import { ThemeProvider } from '@mui/material/styles'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

import EventDetailCard from './EventDetailCard'
import { THEME_REGISTRY } from '../../theme/themeRegistry'
import type { EventRow } from '../../pages/maintenanceTypes'

const theme = THEME_REGISTRY.default.build('light')
const base = {
  id: 1, plan: 5, plan_title: 'Preventiva', inventory: 12, inventory_name: 'PACS', customer_name: 'AUSL', performed_at: '2026-11-20',
  result: 'ok', pdf_url: '/api/maintenance-events/1/pdf/', report: null,
} as EventRow
const signed = { ...base, report: { company: 'biotron', company_label: 'Biotron', number: 31170, signed_at: '2026-11-20T10:00:00Z', customer_signer_name: 'Mario Rossi' } } as EventRow

const wrap = (ev: EventRow, over: Partial<{ canChange: boolean }> = {}) => render(
  <ThemeProvider theme={theme}><MemoryRouter>
    <EventDetailCard ev={ev} onClose={vi.fn()} canChange={over.canChange ?? true} canReset canAddIssue pdfBusy={false}
      onUploadPdf={vi.fn()} onDeletePdf={vi.fn()} onNotPlanned={vi.fn()} onReset={vi.fn()} onOpenIssue={vi.fn()} />
  </MemoryRouter></ThemeProvider>,
)

describe('Rapportino firmato dal telefono', () => {
  it('mostra il segno e il firmatario, senza le azioni sul PDF', () => {
    wrap(signed)
    expect(screen.getByText('Firmato · Biotron n. 31170')).toBeTruthy()
    expect(screen.getByText('firmato da Mario Rossi')).toBeTruthy()
    expect(screen.getByLabelText('Apri il PDF')).toBeTruthy()
    expect(screen.queryByLabelText('Sostituisci il PDF')).toBeNull()
    expect(screen.queryByLabelText('Rimuovi il PDF')).toBeNull()
    expect(screen.queryByText('Carica il PDF')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Altre azioni' }))
    expect(screen.queryByText('Segna come non prevista')).toBeNull()
    expect(screen.queryByText('Elimina il rapportino')).toBeNull()
  })

  it('un rapportino normale conserva Sostituisci, Rimuovi e «Segna come non prevista»', () => {
    wrap(base)
    expect(screen.queryByText(/^Firmato ·/)).toBeNull()
    expect(screen.getByLabelText('Sostituisci il PDF')).toBeTruthy()
    expect(screen.getByLabelText('Rimuovi il PDF')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Altre azioni' }))
    expect(screen.getByText('Segna come non prevista')).toBeTruthy()
    expect(screen.getByText('Elimina il rapportino')).toBeTruthy()
  })
})
