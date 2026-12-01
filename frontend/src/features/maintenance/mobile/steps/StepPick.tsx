import * as React from 'react'
import { Alert, Box, ButtonBase, CircularProgress, InputAdornment, TextField, Typography } from '@mui/material'
import SearchIcon from '@mui/icons-material/Search'

import { apiErrorToMessage } from '@shared/api/error'
import { api } from '@shared/api/client'
import { fetchAll } from '../../../../api/fetchAll'
import type { MtTarget, TodoRow } from '../../../../pages/maintenanceTypes'
import { dShort } from '../../../contracts/contractModel'
import { rowKey, rowName, rowSub } from '../../mtModel'
import type { PoRequest } from '../reportDraft'
import { BigChoice, StepTitle } from './parts'
import { TARGET_LABEL } from '../../../assets/groupLabels'

type Lists = { overdue: TodoRow[]; next30: TodoRow[] }

/**
 * «Richieste per te»: i rapporti d'intervento chiesti dall'ufficio su un PO e assegnati a chi apre la pagina
 * (`GET /po-report-requests/mine/`). Se la chiamata fallisce (modulo spento: 404) la sezione non si vede.
 */
function PoRequestsSection({ onPick, onState, showEmpty }: { onPick: (r: PoRequest) => void; onState?: (s: 'ok' | 'failed') => void; showEmpty?: boolean }) {
  const [rows, setRows] = React.useState<PoRequest[] | null>(null)
  React.useEffect(() => {
    let alive = true
    api.get<PoRequest[] | { results?: PoRequest[] }>('/po-report-requests/mine/')
      .then(({ data }) => {
        if (!alive) return
        setRows(Array.isArray(data) ? data : (data?.results ?? []))
        onState?.('ok')
      })
      .catch(() => { if (alive) { setRows(null); onState?.('failed') } })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  if (rows && !rows.length && showEmpty) return <Typography sx={{ color: 'text.secondary', fontSize: 14, py: 2 }}>Nessuna richiesta aperta per te.</Typography>
  if (!rows?.length) return null
  return (
    <Box component="section" sx={{ display: 'grid', gap: 1 }}>
      <Typography component="h3" sx={{ fontSize: 12, fontWeight: 650, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'text.secondary' }}>
        Richieste per te · {rows.length}
      </Typography>
      {rows.map((r) => (
        <ButtonBase key={r.id} onClick={() => onPick(r)} sx={{
          display: 'grid', gridTemplateColumns: '1fr auto', gap: 1, alignItems: 'center', textAlign: 'left', minHeight: 64,
          p: '10px 14px', borderRadius: '10px', border: '1px solid', borderColor: 'divider', bgcolor: 'background.paper',
          '&.Mui-focusVisible': { boxShadow: (t) => t.palette.archie.focusRing },
        }}>
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: 15, fontWeight: 600 }} noWrap>PO {r.po_number}</Typography>
            <Typography sx={{ fontSize: 12.5, color: 'text.secondary' }} noWrap>{r.customer_name}</Typography>
            <Typography sx={{ fontSize: 12, color: 'text.secondary' }} noWrap>{r.description}</Typography>
          </Box>
          <Box component="span" sx={{ fontSize: 12, fontWeight: 600, px: 1, lineHeight: '24px', borderRadius: '6px', whiteSpace: 'nowrap', bgcolor: 'archie.neutralBg', color: 'text.secondary' }}>
            {dShort(r.requested_at.slice(0, 10))}
          </Box>
        </ButtonBase>
      ))}
    </Box>
  )
}

/**
 * Passo 1 · Cosa: richieste del PO assegnate a te e, con il permesso di manutenzione (`todo`), le scadenze
 * scadute e dei prossimi 30 giorni, con ricerca e interruttore IT Asset | Device.
 */
export default function StepPick({ onPick, onPickRequest, todo = true, onRequestsState }: {
  onPick: (row: TodoRow) => void
  onPickRequest?: (r: PoRequest) => void
  /** false: chi non ha i permessi di manutenzione vede solo «Richieste per te». */
  todo?: boolean
  onRequestsState?: (s: 'ok' | 'failed') => void
}) {
  const [target, setTarget] = React.useState<MtTarget>('inventory')
  const [search, setSearch] = React.useState('')
  const [query, setQuery] = React.useState('')
  const [lists, setLists] = React.useState<Lists | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    const t = setTimeout(() => setQuery(search.trim()), 300)
    return () => clearTimeout(t)
  }, [search])

  React.useEffect(() => {
    if (!todo) return
    const ctl = new AbortController()
    setLists(null); setError(null)
    const base = { target, ...(query ? { search: query } : {}) }
    Promise.all([
      fetchAll<TodoRow>('/maintenance-plans/todo/', { ...base, due: 'overdue' }, { signal: ctl.signal }),
      fetchAll<TodoRow>('/maintenance-plans/todo/', { ...base, due: 'next30' }, { signal: ctl.signal }),
    ]).then(([overdue, next30]) => setLists({ overdue, next30 }))
      .catch((e) => { if (!ctl.signal.aborted) setError(apiErrorToMessage(e)) })
    return () => ctl.abort()
  }, [target, query, todo])

  const section = (title: string, rows: TodoRow[], late: boolean) => (rows.length ? (
    <Box component="section" sx={{ display: 'grid', gap: 1 }}>
      <Typography component="h3" sx={{ fontSize: 12, fontWeight: 650, textTransform: 'uppercase', letterSpacing: '0.04em', color: late ? 'error.main' : 'text.secondary' }}>
        {title} · {rows.length}
      </Typography>
      {rows.map((r) => (
        <ButtonBase key={rowKey(r)} onClick={() => onPick(r)} sx={{
          display: 'grid', gridTemplateColumns: '1fr auto', gap: 1, alignItems: 'center', textAlign: 'left', minHeight: 64,
          p: '10px 14px', borderRadius: '10px', border: '1px solid', borderColor: 'divider', bgcolor: 'background.paper',
          '&.Mui-focusVisible': { boxShadow: (t) => t.palette.archie.focusRing },
        }}>
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: 15, fontWeight: 600 }} noWrap>{rowName(r)}</Typography>
            <Typography sx={{ fontSize: 12.5, color: 'text.secondary' }} noWrap>{[r.customer_name, r.site_name].filter(Boolean).join(' · ')}</Typography>
            <Typography sx={{ fontSize: 12, color: 'text.secondary' }} noWrap>{[r.plan_title, rowSub(r)].filter(Boolean).join(' · ')}</Typography>
          </Box>
          <Box component="span" sx={{
            fontSize: 12, fontWeight: 600, px: 1, lineHeight: '24px', borderRadius: '6px', whiteSpace: 'nowrap',
            bgcolor: late ? 'error.light' : 'archie.neutralBg', color: late ? 'error.main' : 'text.secondary',
          }}>{dShort(r.next_due_date)}</Box>
        </ButtonBase>
      ))}
    </Box>
  ) : null)

  const requests = onPickRequest ? <PoRequestsSection onPick={onPickRequest} onState={onRequestsState} showEmpty={!todo} /> : null
  if (!todo) {
    return (
      <Box sx={{ display: 'grid', gap: 2 }}>
        <StepTitle hint="I rapporti d'intervento che l'ufficio ha chiesto a te.">Richieste</StepTitle>
        {requests}
      </Box>
    )
  }
  return (
    <Box sx={{ display: 'grid', gap: 2 }}>
      {requests}
      <StepTitle hint="Scegli la manutenzione da registrare: scadute e prossimi 30 giorni.">Quale scadenza</StepTitle>
      <BigChoice label="Lato" columns={2} value={target} onChange={setTarget}
        options={[{ value: 'inventory', label: TARGET_LABEL.inventory }, { value: 'device', label: TARGET_LABEL.device }]} />
      <TextField fullWidth type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cliente, asset o S/N"
        slotProps={{ htmlInput: { 'aria-label': 'Cerca' }, input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }}
        sx={{ '& .MuiInputBase-root': { minHeight: 48, fontSize: 16 } }} />
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!lists && !error ? <Box sx={{ display: 'grid', placeItems: 'center', py: 4 }}><CircularProgress size={28} /></Box> : null}
      {lists ? (
        lists.overdue.length + lists.next30.length ? (
          <>
            {section('Scadute', lists.overdue, true)}
            {section('Prossimi 30 giorni', lists.next30, false)}
          </>
        ) : <Typography sx={{ color: 'text.secondary', fontSize: 14, py: 2 }}>{query ? 'Nessuna scadenza trovata.' : 'Nessuna scadenza nei prossimi 30 giorni.'}</Typography>
      ) : null}
    </Box>
  )
}
