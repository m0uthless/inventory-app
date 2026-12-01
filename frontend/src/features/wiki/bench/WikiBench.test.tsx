import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ThemeProvider } from '@mui/material/styles'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { THEME_REGISTRY } from '../../../theme/themeRegistry'
import { fillParams, queryParams } from './model'
import PageEditor from './PageEditor'
import PageWindow from './PageWindow'
import WikiBench from './WikiBench'

const theme = THEME_REGISTRY.default.build('light')
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
const navigate = vi.hoisted(() => vi.fn())
vi.mock('@shared/api/client', () => ({ api }))
vi.mock('@shared/ui/toast', () => ({ useToast: () => toast }))
vi.mock('../../../auth/AuthProvider', () => ({ useAuth: () => ({ hasPerm: () => true }) }))
vi.mock('../../../ui/RichEditor', () => ({ default: () => null }))
vi.mock('../../../ui/campo/PageHead', async (orig) => ({ ...(await orig<typeof import('../../../ui/campo/PageHead')>()), PageHead: () => null }))
vi.mock('react-router-dom', async (orig) => ({ ...(await orig<typeof import('react-router-dom')>()), useNavigate: () => navigate }))

const PAGE = {
  id: 103, kb_code: 'KB0000103', title: 'Errore DICOM send dalla modalità', slug: 'errore-dicom', category: 2, category_name: 'Procedure',
  summary: 'Gli studi non arrivano al PACS.', tags: ['dicom'], content_markdown: '…', kind: 'errore', is_published: true,
  structure: { error_message: 'Association rejected', cause: 'Nodo assente.', steps: ['Annota AE title.', 'Fai un echo DICOM.'], commands: [{ label: 'Echo', lang: 'bash', body: 'echoscu 10.0.0.1 104' }], query_ids: [] },
  view_count: 5, rating_count: 0, created_at: '2026-11-01T10:00:00Z', updated_at: '2026-11-25T10:00:00Z',
}

const answer = (url: string) => {
  if (url === '/wiki-pages/103/') return Promise.resolve({ data: PAGE })
  if (url === '/wiki-pages/103/usage/') return Promise.resolve({ data: { resolved_count: 14, last_used_at: null, open: [] } })
  if (url === '/wiki-categories/') return Promise.resolve({ data: { results: [{ id: 2, name: 'Procedure' }] } })
  return Promise.resolve({ data: { results: [] } })
}

describe('Wiki nuova', () => {
  beforeEach(() => {
    Object.values(api).forEach((f) => f.mockReset()); navigate.mockReset(); toast.success.mockReset()
    api.get.mockImplementation(answer)
    api.post.mockResolvedValue({ data: {} })
    api.patch.mockResolvedValue({ data: {} })
  })

  it('i parametri «:nome» di una query si compilano prima di copiare', () => {
    const body = "SELECT * FROM ordini WHERE giorni > :giorni AND reparto = ':reparto' AND ora = '10:30'"
    expect(queryParams(body)).toEqual(['giorni', 'reparto'])
    expect(fillParams(body, { giorni: '2' })).toBe("SELECT * FROM ordini WHERE giorni > 2 AND reparto = ':reparto' AND ora = '10:30'")
  })

  it('la finestra mostra il modello «Errore noto» e, da una issue, «Mi ha risolto» la collega come procedura', async () => {
    render(<ThemeProvider theme={theme}><MemoryRouter><PageWindow pageId={103} issueId={1041} onClose={vi.fn()} /></MemoryRouter></ThemeProvider>)
    expect((await screen.findAllByText('Association rejected')).length).toBeGreaterThan(0)
    expect(screen.getByText('Come si risolve')).toBeInTheDocument()
    expect(screen.getAllByText('Errore noto').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: /Mi ha risolto/ }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/wiki-links/', { page: 103, entity_type: 'issue', entity_id: 1041 }))
    expect(toast.success).toHaveBeenCalledWith('Collegata alla issue #1041 come procedura')
  })

  it('la modifica a modello salva i campi, non il testo', async () => {
    render(<ThemeProvider theme={theme}><MemoryRouter initialEntries={['/wiki/103/modifica']}><Routes><Route path="/wiki/:id/modifica" element={<PageEditor />} /></Routes></MemoryRouter></ThemeProvider>)
    const step = await screen.findByLabelText('Passo 2')
    fireEvent.change(step, { target: { value: 'Fai un echo DICOM verso la modalità.' } })
    expect(screen.getByText(/1 modifica/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Salva le modifiche' }))
    await waitFor(() => expect(api.patch).toHaveBeenCalled())
    const [url, payload] = api.patch.mock.calls[0]
    expect(url).toBe('/wiki-pages/103/')
    expect(payload.kind).toBe('errore')
    expect(payload.structure.steps).toEqual(['Annota AE title.', 'Fai un echo DICOM verso la modalità.'])
    expect(payload.content_markdown).toBeUndefined()
    expect(navigate).toHaveBeenCalledWith('/wiki/103', { replace: true })
  })

  it('passando a un modello da una pagina libera avvisa che il testo verrà sostituito', async () => {
    api.get.mockImplementation((url: string) => (url === '/wiki-pages/103/'
      ? Promise.resolve({ data: { ...PAGE, kind: 'libera', structure: {}, content_markdown: '<p>Testo di prima</p>' } })
      : answer(url)))
    render(<ThemeProvider theme={theme}><MemoryRouter initialEntries={['/wiki/103/modifica']}><Routes><Route path="/wiki/:id/modifica" element={<PageEditor />} /></Routes></MemoryRouter></ThemeProvider>)
    fireEvent.click(await screen.findByRole('button', { name: /Procedura/ }))
    expect(screen.getByText('Il testo libero verrà sostituito')).toBeInTheDocument()
  })

  it('la rotella della ricerca si ferma quando si svuota il campo, anche se la risposta non è arrivata', async () => {
    api.get.mockImplementation((url: string) => (url === '/wiki-search/' ? new Promise(() => {}) : Promise.resolve({ data: url.endsWith('recent/') || url.endsWith('changes/') ? [] : { results: [] } })))
    render(<ThemeProvider theme={theme}><MemoryRouter initialEntries={['/wiki']}><Routes><Route path="/wiki" element={<WikiBench />} /></Routes></MemoryRouter></ThemeProvider>)
    const input = await screen.findByLabelText('Cerca nella Wiki')
    fireEvent.change(input, { target: { value: 'dicom' } })
    expect(await screen.findByRole('progressbar')).toBeInTheDocument()
    fireEvent.change(input, { target: { value: '' } })
    await waitFor(() => expect(screen.queryByRole('progressbar')).not.toBeInTheDocument())
  })
})
