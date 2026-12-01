import * as React from 'react'
import { createPortal } from 'react-dom'
import { Box, Typography, useMediaQuery } from '@mui/material'
import type { Theme } from '@mui/material/styles'
import { useOwnPageHeader, usePageSlots } from '../../layout/PageHeaderContext'

type Props = {
  title: string
  /** Riga breve accanto al titolo (conteggi, anno…). */
  meta?: React.ReactNode
  /** Controlli subito dopo il titolo (es. selettore anno). */
  inline?: React.ReactNode
  /** Azioni secondarie, allineate a destra nella riga dei controlli. */
  actions?: React.ReactNode
  /** Azione principale: su desktop sale nella barra in alto, accanto alla campana. */
  primary?: React.ReactNode
  /** Controllo piccolo che sale nella linguetta accanto al titolo (es. menu dell'area). */
  tab?: React.ReactNode
}

/**
 * Posti della shell disponibili solo su desktop: su telefono la testata resta
 * tutta nella pagina, come prima.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useHeaderSlots() {
  const slots = usePageSlots()
  const desktop = useMediaQuery((t: Theme) => t.breakpoints.up('md'), { noSsr: true })
  return desktop ? slots : { ...slots, tab: null, action: null, viewTools: null }
}

/** Titolo nella linguetta del foglio (anteprima th-base, proposta D). */
export function PageTabTitle({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <>
      <Typography component="h1" noWrap sx={{ fontSize: 20, fontWeight: 650, letterSpacing: '-0.015em', lineHeight: 1.2, minWidth: 0 }}>{title}</Typography>
      {children ? <Box sx={{ display: 'flex', alignItems: 'center', flex: 'none' }}>{children}</Box> : null}
    </>
  )
}

/**
 * Testata di pagina (DESIGN.md › Layout). Su desktop il titolo va nella
 * linguetta del foglio e l'azione principale nella barra in alto; nella pagina
 * resta, se serve, una sola riga con i controlli. Sostituisce il titolo automatico della shell.
 */
export function PageHead({ title, meta, inline, actions, primary, tab }: Props) {
  useOwnPageHeader()
  const slots = useHeaderSlots()
  const inTab = Boolean(slots.tab)
  const inBar = Boolean(slots.action)
  const metaEl = meta ? <Typography component="span" sx={{ fontSize: 12, color: 'text.secondary', display: { xs: 'none', sm: 'inline' }, '& b': { color: 'text.primary', fontWeight: 650 } }}>{meta}</Typography> : null
  const end = actions || (primary && !inBar) ? (
    <Box sx={{ ml: 'auto', display: 'flex', gap: 1, alignItems: 'center', alignSelf: 'center', flexWrap: 'wrap' }}>{actions}{inBar ? null : primary}</Box>
  ) : null
  const row = inline || metaEl || end
  return (
    <>
      {inTab && slots.tab ? createPortal(<PageTabTitle title={title}>{tab}</PageTabTitle>, slots.tab) : null}
      {inBar && primary && slots.action ? createPortal(primary, slots.action) : null}
      {inTab ? (
        row ? (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1.5, flexWrap: 'wrap', minHeight: 32 }}>
            {inline ? <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>{inline}</Box> : null}
            {metaEl}
            {end}
          </Box>
        ) : null
      ) : (
        <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1.5, mb: 2, flexWrap: 'wrap', minHeight: 32 }}>
          <Typography variant="h4" component="h1">{title}</Typography>
          {tab ? <Box sx={{ alignSelf: 'center', display: 'flex' }}>{tab}</Box> : null}
          {inline ? <Box sx={{ alignSelf: 'center', display: 'flex' }}>{inline}</Box> : null}
          {metaEl}
          {end}
        </Box>
      )}
    </>
  )
}
