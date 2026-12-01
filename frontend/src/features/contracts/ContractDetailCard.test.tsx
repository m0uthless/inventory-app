import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ThemeProvider } from '@mui/material/styles'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

import ContractDetailCard from './ContractDetailCard'
import { THEME_REGISTRY } from '../../theme/themeRegistry'
import type { ContractDetail, Seller } from './types'

const theme = THEME_REGISTRY.default.build('light')
vi.mock('@shared/ui/toast', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }))
vi.mock('../customers/CustomerTabs', () => ({ AuditFeedPanel: () => null }))

const base: ContractDetail = {
  id: 9, code: 'CTR-2026-014', title: 'Assistenza PACS', customer: 2, customer_name: 'AUSL Imola', contract_type: 'manutenzione' as ContractDetail['contract_type'],
  contract_type_label: 'Manutenzione', seller: null, seller_name: null, company: '', start_date: '2026-01-01', end_date: '2026-12-31', reminder_days: 60,
  reminder_date: '2026-11-01', total_value: '12000.00', billing_freq: 'annuale' as ContractDetail['billing_freq'], billing_freq_label: 'Annuale', status: 'attivo',
  status_label: 'Attivo', expiry_state: 'renew', devices: [], devices_detail: [], document_url: null, document_filename: null, notes: '',
  created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', deleted_at: null,
}
const sellers = [{ id: 4, name: 'Marco Bassi', is_active: true }] as Seller[]

const show = (detail: ContractDetail = base, canChange = true) => {
  const onPatch = vi.fn().mockResolvedValue(undefined)
  render(<ThemeProvider theme={theme}><MemoryRouter>
    <ContractDetailCard detail={detail} loading={false} sellers={sellers} companies={['Biotron']} canChange={canChange} canDelete canViewValue documentBusy={false}
      onClose={vi.fn()} onEdit={vi.fn()} onDelete={vi.fn()} onRestore={vi.fn()} onRenew={vi.fn()} onPatch={onPatch} onCopy={vi.fn()} onOpenCustomer={vi.fn()}
      onUploadDocument={vi.fn()} onDeleteDocument={vi.fn()} />
  </MemoryRouter></ThemeProvider>)
  return { onPatch }
}

describe('ContractDetailCard · proprietà nella testata', () => {
  it('niente card «Dettagli»; stato e venditore si cambiano al volo', async () => {
    const { onPatch } = show()
    expect(screen.queryByText('Dettagli')).not.toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: 'Venditore: cambia' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Marco Bassi' }))
    expect(onPatch).toHaveBeenCalledWith({ seller: 4 }, 'Venditore: Marco Bassi')
    fireEvent.click(screen.getByRole('button', { name: 'Stato: cambia' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Chiuso' }))
    expect(onPatch).toHaveBeenCalledWith({ status: 'chiuso' }, 'Stato: Chiuso')
  })

  it('in modifica titolo e fatturazione dalla testata, un solo salvataggio', async () => {
    const { onPatch } = show()
    fireEvent.click(await screen.findByRole('button', { name: 'Altre azioni' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Modifica' }))
    fireEvent.change(screen.getByLabelText('Titolo'), { target: { value: 'Assistenza PACS e RIS' } })
    fireEvent.click(screen.getByRole('button', { name: 'Fatturazione: cambia' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Mensile' }))
    fireEvent.click(screen.getByRole('button', { name: 'Salva le modifiche' }))
    await waitFor(() => expect(onPatch).toHaveBeenCalledWith({ title: 'Assistenza PACS e RIS', billing_freq: 'mensile' }, 'Contratto aggiornato'))
  })

  it('senza permesso le proprietà si leggono soltanto', async () => {
    show(base, false)
    await screen.findByText('Assistenza PACS')
    expect(screen.queryByRole('button', { name: 'Stato: cambia' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Venditore: cambia' })).not.toBeInTheDocument()
  })
})
