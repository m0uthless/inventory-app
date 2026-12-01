import { fireEvent, render, screen, within } from '@testing-library/react'
import { ThemeProvider } from '@mui/material/styles'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { createArchieTheme } from '../../theme'
import { PageHeaderProvider, usePageSlots } from '../../layout/PageHeaderContext'
import { PageHead } from './PageHead'
import { ViewTabs } from './ViewTabs'
import { TableBar } from './TableBar'
import { AreaMenu } from './AreaMenu'

const theme = createArchieTheme('default', 'light')
const realMatchMedia = window.matchMedia

function setDesktop(on: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: on, media: query, onchange: null,
    addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
}

/** Finta shell: i due posti della barra in alto, come in AppLayout. */
function Shell({ children }: { children: ReactNode }) {
  const { setTab, setAction } = usePageSlots()
  return (
    <>
      <header>
        <div data-testid="tab" ref={setTab} />
        <div data-testid="action" ref={setAction} />
      </header>
      <main data-testid="page">{children}</main>
    </>
  )
}

const ui = (children: ReactNode) => render(<ThemeProvider theme={theme}><PageHeaderProvider><Shell>{children}</Shell></PageHeaderProvider></ThemeProvider>)

const bar = (filters: { key: string; label: string; values: string }[] = []) => (
  <TableBar filters={filters} onRemoveFilter={() => {}} onClearFilters={() => {}} q="" onQChange={() => {}} onExport={() => {}} />
)

beforeEach(() => setDesktop(true))
afterEach(() => { window.matchMedia = realMatchMedia })

describe('PageHead con la linguetta', () => {
  it('su desktop porta il titolo nella linguetta e l\'azione principale nella barra', () => {
    ui(<PageHead title="Issue" tab={<button>Area</button>} actions={<button>Venditori</button>} primary={<button>Nuova issue</button>} />)
    const tab = screen.getByTestId('tab')
    expect(within(tab).getByRole('heading', { name: 'Issue' })).toBeInTheDocument()
    expect(within(tab).getByRole('button', { name: 'Area' })).toBeInTheDocument()
    expect(within(screen.getByTestId('action')).getByRole('button', { name: 'Nuova issue' })).toBeInTheDocument()
    const page = screen.getByTestId('page')
    expect(within(page).queryByRole('heading')).toBeNull()
    expect(within(page).getByRole('button', { name: 'Venditori' })).toBeInTheDocument()
  })

  it('su telefono lascia tutta la testata nella pagina', () => {
    setDesktop(false)
    ui(<PageHead title="Issue" primary={<button>Nuova issue</button>} />)
    const page = screen.getByTestId('page')
    expect(within(page).getByRole('heading', { name: 'Issue' })).toBeInTheDocument()
    expect(within(page).getByRole('button', { name: 'Nuova issue' })).toBeInTheDocument()
    expect(screen.getByTestId('tab')).toBeEmptyDOMElement()
  })
})

describe('TableBar sotto le viste', () => {
  const tabs = [{ key: 'all', label: 'Tutte', count: 3 }]

  it('porta gli strumenti nella riga delle viste e nasconde «Nessun filtro»', () => {
    ui(<><ViewTabs tabs={tabs} value="all" onChange={() => {}} />{bar()}</>)
    expect(within(screen.getByRole('tablist')).getByRole('button', { name: 'Esporta le righe visibili' })).toBeInTheDocument()
    expect(screen.queryByText(/Nessun filtro/)).toBeNull()
  })

  it('con un filtro attivo mostra di nuovo la riga dei filtri', () => {
    ui(<><ViewTabs tabs={tabs} value="all" onChange={() => {}} />{bar([{ key: 'st', label: 'Stato', values: 'Aperta' }])}</>)
    expect(screen.getByText(/Aperta/)).toBeInTheDocument()
    expect(within(screen.getByRole('tablist')).getByRole('button', { name: 'Esporta le righe visibili' })).toBeInTheDocument()
  })

  it('senza viste tiene la riga com\'era', () => {
    ui(bar())
    expect(screen.getByText(/Nessun filtro/)).toBeInTheDocument()
  })
})

describe('Viste con i numeri', () => {
  it('mostra numero e contesto in ogni vista e cambia vista al clic', () => {
    const onChange = vi.fn()
    ui(<ViewTabs numbers value="a" onChange={onChange} aside={<span>Per priorità</span>} tabs={[
      { key: 'a', label: 'Attive', count: 19, ctx: <><b>1</b> nuova in 7 gg</> },
      { key: 'b', label: 'Scadute', count: 10, tone: 'alert' },
      { key: 'c', label: 'Firmati' },
    ]} />)
    const tab = screen.getByRole('tab', { name: /Attive/ })
    expect(tab).toHaveAttribute('aria-selected', 'true')
    expect(tab.textContent).toContain('19')
    expect(tab.textContent).toContain('nuova in 7 gg')
    expect(screen.getByRole('tab', { name: 'Firmati' })).toBeInTheDocument()
    expect(screen.getByText('Per priorità')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: /Scadute/ }))
    expect(onChange).toHaveBeenCalledWith('b')
  })
})

describe('AreaMenu', () => {
  it('mostra l\'area scelta e cambia dal menu', async () => {
    const onChange = vi.fn()
    ui(<AreaMenu value="all" onChange={onChange} options={[{ key: 'r', label: 'Romagna', mine: true }, { key: 'all', label: 'Tutte' }]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Area: tutte' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: /Romagna/ }))
    expect(onChange).toHaveBeenCalledWith('r')
  })
})
