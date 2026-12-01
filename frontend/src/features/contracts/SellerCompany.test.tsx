import { fireEvent, render, screen, within } from '@testing-library/react'
import { ThemeProvider } from '@mui/material/styles'
import { describe, expect, it, vi } from 'vitest'

import { SellerCompany } from './ContractFormParts'
import { emptyForm, type ContractForm } from './contractForm'
import { THEME_REGISTRY } from '../../theme/themeRegistry'

const theme = THEME_REGISTRY.default.build('light')

const show = (f: ContractForm, set = vi.fn()) =>
  render(<ThemeProvider theme={theme}><SellerCompany f={f} set={set} errors={{}} sellers={[]} companies={['Biotron', 'Philips']} /></ThemeProvider>)

describe('SellerCompany · Società dall\'elenco Vendor', () => {
  it('parte vuota, senza proposta dal cliente', () => {
    show(emptyForm(3))
    expect(screen.getByText('Scegli…')).toBeInTheDocument()
    expect(screen.queryByText('Proposta dal cliente')).not.toBeInTheDocument()
    expect(screen.queryByText('Dal cliente')).not.toBeInTheDocument()
  })

  it('sceglie una voce dell\'elenco come testo', () => {
    const set = vi.fn()
    show(emptyForm(3), set)
    fireEvent.mouseDown(within(screen.getByTestId('ct-company')).getByRole('combobox'))
    fireEvent.click(screen.getByRole('option', { name: 'Philips' }))
    expect(set).toHaveBeenCalledWith('company', 'Philips')
  })

  it('una società tolta dall\'elenco resta scelta e segnalata', () => {
    show({ ...emptyForm(3), company: 'Medical Imaging' })
    fireEvent.mouseDown(within(screen.getByTestId('ct-company')).getByRole('combobox'))
    expect(screen.getByRole('option', { name: "Medical Imaging (non più nell'elenco)" })).toBeInTheDocument()
  })
})
