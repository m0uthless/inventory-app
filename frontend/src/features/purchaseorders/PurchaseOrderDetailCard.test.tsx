import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ThemeProvider } from '@mui/material/styles'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import PurchaseOrderDetailCard, { type PoEvent } from './PurchaseOrderDetailCard'
import { THEME_REGISTRY } from '../../theme/themeRegistry'
import type { PurchaseOrderDetail } from './types'

const theme = THEME_REGISTRY.default.build('light')
const apiMock = vi.hoisted(() => ({ post: vi.fn() }))
vi.mock('@shared/api/client', () => ({ api: apiMock }))
vi.mock('@shared/ui/toast', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }))

const base = {
  id: 142, offer_date: '2026-10-20', description: 'Migrazione storage su NAS', client_name: 'Philips', customer: 2, customer_name: 'AUSL Imola',
  purchase_order: '', invoice_number: '', is_invoiced: false, kind: 'extra', kind_label: 'Extra', status: 'inviato', status_label: 'Inviato', is_editable: false,
  sent_at: '2026-10-24T09:00:00Z', received_at: null, invoiced_at: null, documents: [], amount_mode: 'fisso', amount: '18400.00', costs_incurred: '9800.00',
  notes: '', followed_by: null, followed_by_name: null,
} as unknown as PurchaseOrderDetail

const AREAS = [{ id: 3, label: 'Radiologia' }, { id: 4, label: 'Cardiologia' }]
const show = (detail: PurchaseOrderDetail = base, extra: { myArea?: number | null; isSuperuser?: boolean; events?: PoEvent[] } = {}) => {
  const onReportChanged = vi.fn()
  const onPatch = vi.fn().mockResolvedValue(undefined)
  const onAdvance = vi.fn()
  render(<ThemeProvider theme={theme}><MemoryRouter>
    <PurchaseOrderDetailCard detail={detail} loading={false} committenteColor="#3f7fbf" canChange canDelete events={[]} users={[{ id: 7, label: 'Anna Ferri' }]} meId={5} areas={AREAS} {...extra}
      onClose={vi.fn()} onEdit={vi.fn()} onDelete={vi.fn()} onRestore={vi.fn()} onCopy={vi.fn()} onPatch={onPatch} onAdvance={onAdvance} onRevert={vi.fn()}
      uploadingSlot={null} deletingDocId={null} onUploadDocument={vi.fn()} onDeleteDocument={vi.fn()} onReportChanged={onReportChanged} />
  </MemoryRouter></ThemeProvider>)
  return { onPatch, onAdvance, onReportChanged }
}

describe('PurchaseOrderDetailCard', () => {
  it('la card Importo dice il margine in una frase, la perdita in rosso e chiede i costi se mancano', async () => {
    show({ ...base, amount: '1800.00', costs_incurred: '600.00' } as PurchaseOrderDetail)
    expect((await screen.findByTestId('po-margin')).textContent).toMatch(/Margine 1\.200,00\s€ · 67%.*Costi sostenuti 600,00\s€ su 1\.800,00\s€\./)
  })

  it('costi oltre l’importo: «In perdita di …»', async () => {
    show({ ...base, amount: '1000.00', costs_incurred: '1250.00' } as PurchaseOrderDetail)
    expect((await screen.findByTestId('po-margin')).textContent).toMatch(/In perdita di 250,00\s€/)
  })

  it('senza costi chiede di inserirli', async () => {
    show({ ...base, costs_incurred: null } as unknown as PurchaseOrderDetail)
    expect((await screen.findByTestId('po-margin')).textContent).toMatch(/Margine da calcolare.*Inserisci i costi sostenuti/)
  })

  it("l'attività recente racconta richiesta e rapportino in italiano", async () => {
    const ev = (id: number, changes: PoEvent['changes']): PoEvent => ({ id, created_at: '2026-11-24T10:00:00Z', action: 'update', actor_username: 'anna', changes })
    show(base, { events: [
      ev(1, { report_request: { from: null, to: 'richiesto a Mario Rossi' } }),
      ev(2, { report_request: { from: 'richiesta aperta', to: 'annullata' } }),
      ev(3, { signed_report: { from: 'Biotron S.p.A. n. 6', to: 'nel Cestino' } }),
      ev(4, { signed_report: { from: 'nel Cestino', to: 'Biotron S.p.A. n. 6' } }),
    ] })
    expect(await screen.findByText(/ha chiesto il rapporto d'intervento a/)).toBeInTheDocument()
    expect(screen.getByText('Mario Rossi')).toBeInTheDocument()
    expect(screen.getByText(/ha annullato la richiesta del rapporto d'intervento/)).toBeInTheDocument()
    expect(screen.getByText(/ha spostato nel Cestino il rapportino/)).toBeInTheDocument()
    expect(screen.getByText(/ha ripristinato il rapportino/)).toBeInTheDocument()
    expect(screen.queryByText(/report_request|signed_report/)).not.toBeInTheDocument()
  })

  it('«Seguito da» si sceglie al volo, e «Lo seguo io» quando non lo segue nessuno', async () => {
    const { onPatch } = show()
    fireEvent.click(await screen.findByRole('button', { name: 'Lo seguo io' }))
    expect(onPatch).toHaveBeenCalledWith({ followed_by: 5 }, 'Lo segui tu')
    fireEvent.click(screen.getByRole('button', { name: 'Seguito da: cambia' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Anna Ferri' }))
    expect(onPatch).toHaveBeenCalledWith({ followed_by: 7 }, 'Seguito da Anna Ferri')
  })

  it('lo stato nella testata va avanti o indietro di un passo', async () => {
    const { onAdvance } = show()
    fireEvent.click(await screen.findByRole('button', { name: 'Stato: cambia' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Registra PO ricevuto' }))
    expect(onAdvance).toHaveBeenCalled()
  })

  it('in modifica tipo dalla testata, numero PO e data nel flusso', async () => {
    const { onPatch } = show()
    fireEvent.click(await screen.findByRole('button', { name: 'Altre azioni' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Modifica' }))
    fireEvent.click(screen.getByRole('button', { name: 'Tipo: cambia' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Ordinario' }))
    fireEvent.change(screen.getByLabelText('Numero fattura'), { target: { value: 'F-12' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salva le modifiche' }))
    await waitFor(() => expect(onPatch).toHaveBeenCalledWith({ kind: 'ordinario', invoice_number: 'F-12' }, 'Purchase Order aggiornato'))
  })

  it("l'azione principale fa avanzare il flusso", async () => {
    const { onAdvance } = show()
    fireEvent.click(await screen.findByRole('button', { name: 'Registra PO ricevuto' }))
    expect(onAdvance).toHaveBeenCalled()
  })

  it("dopo l'invio descrizione e importo restano bloccati in modifica; il resto si salva", async () => {
    const { onPatch } = show()
    fireEvent.click(await screen.findByRole('button', { name: 'Altre azioni' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Modifica' }))
    expect(screen.queryByLabelText('Descrizione')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Importo: cambia' })).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Numero PO'), { target: { value: 'PO-2026-00871' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salva le modifiche' }))
    await waitFor(() => expect(onPatch).toHaveBeenCalledWith({ purchase_order: 'PO-2026-00871' }, 'Purchase Order aggiornato'))
  })

  it("mostra l'area e la modifica invia `area`", async () => {
    const { onPatch } = show({ ...base, area: 3, area_label: 'Radiologia' } as PurchaseOrderDetail, { myArea: 3 })
    expect(await screen.findByText('Radiologia')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Area: cambia' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Cardiologia' }))
    expect(onPatch).toHaveBeenCalledWith({ area: 4 }, 'Area aggiornata')
  })

  it("un PO di un'altra area è in sola lettura", async () => {
    show({ ...base, area: 3, area_label: 'Radiologia' } as PurchaseOrderDetail, { myArea: 4 })
    await screen.findByText('Sola lettura')
    expect(screen.queryByRole('button', { name: 'Seguito da: cambia' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Altre azioni' }))
    expect(screen.getByRole('menuitem', { name: 'Modifica' })).toHaveAttribute('aria-disabled', 'true')
  })

  it('il superuser modifica anche i PO di altre aree', async () => {
    show({ ...base, area: 3, area_label: 'Radiologia' } as PurchaseOrderDetail, { myArea: 4, isSuperuser: true })
    expect(await screen.findByRole('button', { name: 'Seguito da: cambia' })).toBeEnabled()
  })

  describe('rapporto d\'intervento', () => {
    beforeEach(() => { apiMock.post.mockReset() })
    const followed = { ...base, followed_by: 7, followed_by_name: 'Mario Rossi' } as PurchaseOrderDetail

    it('senza «Seguito da» il pulsante è disabilitato e spiega perché', async () => {
      show()
      expect(await screen.findByRole('button', { name: "Richiedi rapporto d'intervento" })).toBeDisabled()
      expect(screen.getByText('Prima scegli chi segue il PO.')).toBeInTheDocument()
    })

    it('«Richiedi…» chiama request-report e poi aggiorna il PO', async () => {
      apiMock.post.mockResolvedValue({ data: {} })
      const { onReportChanged } = show(followed)
      fireEvent.click(await screen.findByRole('button', { name: "Richiedi rapporto d'intervento" }))
      await waitFor(() => expect(apiMock.post).toHaveBeenCalledWith('/purchase-order-entries/142/request-report/'))
      await waitFor(() => expect(onReportChanged).toHaveBeenCalled())
    })

    it('con la richiesta aperta mostra «Richiesto · nome» e «Annulla la richiesta»', async () => {
      apiMock.post.mockResolvedValue({ data: {} })
      show({ ...followed, report_status: 'requested', report_request: { id: 1, assigned_to: 7, assigned_to_name: 'Mario Rossi', requested_by_name: 'Anna Ferri', requested_at: '2026-11-24T09:00:00Z' } } as PurchaseOrderDetail)
      expect(await screen.findByText('Richiesto · Mario Rossi')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: "Richiedi rapporto d'intervento" })).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Annulla la richiesta' }))
      await waitFor(() => expect(apiMock.post).toHaveBeenCalledWith('/purchase-order-entries/142/cancel-report-request/'))
    })

    it('con il firmato mostra numero e PDF, niente «Richiedi»; il Cestino chiede conferma', async () => {
      apiMock.post.mockResolvedValue({ data: {} })
      show({ ...followed, report_status: 'signed', signed_report: { id: 9, company: 'biotron', company_label: 'Biotron', number: 12, signed_at: '2026-11-24T10:00:00Z', customer_signer_name: 'Luigi', pdf_url: '/api/purchase-order-entries/142/signed-report/pdf/' } } as PurchaseOrderDetail)
      expect(await screen.findByText('Firmato · Biotron n. 12')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Apri il PDF' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: "Richiedi rapporto d'intervento" })).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Sposta nel Cestino' }))
      expect(apiMock.post).not.toHaveBeenCalled()
      await screen.findByRole('dialog')
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Sposta nel Cestino' }))
      await waitFor(() => expect(apiMock.post).toHaveBeenCalledWith('/purchase-order-entries/142/signed-report/trash/'))
    })

    it('un rapportino nel Cestino si ripristina', async () => {
      apiMock.post.mockResolvedValue({ data: {} })
      show({ ...followed, has_trashed_report: true } as PurchaseOrderDetail)
      fireEvent.click(await screen.findByRole('button', { name: 'Ripristina il rapportino' }))
      await waitFor(() => expect(apiMock.post).toHaveBeenCalledWith('/purchase-order-entries/142/signed-report/restore/'))
    })

    it('senza permesso di modifica nessuna azione', async () => {
      show({ ...followed, area: 3, area_label: 'Radiologia', has_trashed_report: true } as PurchaseOrderDetail, { myArea: 4 })
      await screen.findByText("Rapporto d'intervento")
      expect(screen.queryByRole('button', { name: "Richiedi rapporto d'intervento" })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Ripristina il rapportino' })).not.toBeInTheDocument()
    })
  })
})
