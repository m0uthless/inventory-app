import type { ReactNode } from 'react'
import { Box, ButtonBase } from '@mui/material'
import type { Theme } from '@mui/material/styles'
import { useHeaderSlots } from './PageHead'
import { SegmentBar } from './KpiStrip'

export type ViewTab = {
  key: string
  label: string
  count?: number | null
  /** alert: conteggio in rosso (scadute); warn: in arancio (da ripassare). */
  tone?: 'default' | 'alert' | 'warn'
  /** Riga breve accanto al numero, solo con `numbers` (es. «1 oggi · 3 entro 7 gg»). */
  ctx?: ReactNode
  onRemove?: () => void
}

type Props = {
  tabs: ViewTab[]
  value: string
  onChange: (key: string) => void
  /** Elementi a destra (es. "Salva vista", cestino). */
  end?: ReactNode
  /** false: niente posto per gli strumenti della tabella (TableBar li tiene nella sua riga). */
  tools?: boolean
  /**
   * Viste con il numero grande e una riga di contesto: prendono il posto della
   * fascia indicatori (anteprima th-base, «Numeri nelle viste»).
   */
  numbers?: boolean
  /** Con `numbers`: un solo indicatore che non è una vista (distribuzione, copertura…), a destra. */
  aside?: ReactNode
}

const toneColor = (tone: ViewTab['tone'], n: number | null | undefined) => (tone === 'alert' && n ? 'error.main' : tone === 'warn' && n ? 'warning.main' : undefined)

function RemoveView({ t }: { t: ViewTab }) {
  return (
    <Box component="span" role="button" tabIndex={0} aria-label={`Elimina la vista ${t.label}`} title="Elimina vista"
      onClick={(e) => { e.stopPropagation(); t.onRemove?.() }}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); t.onRemove?.() } }}
      sx={{ display: 'inline-grid', placeItems: 'center', width: 18, height: 18, borderRadius: '4px', color: 'text.secondary', fontSize: 14, lineHeight: 1, '&:hover': { bgcolor: 'archie.surface2', color: 'text.primary' } }}>×</Box>
  )
}

/** Viste salvate come schede nell'intestazione del riquadro (DESIGN.md › Saved views). */
export function ViewTabs({ tabs, value, onChange, end, tools = true, numbers, aside }: Props) {
  // Su desktop la TableBar porta qui Esporta, lente e Colonne (anteprima th-base, proposta D).
  const { setViewTools } = useHeaderSlots()
  const endBox = end || tools ? (
    <Box sx={{ ml: numbers ? 0 : 'auto', display: 'flex', alignItems: 'center', gap: 0.5, flexShrink: 0, px: numbers ? 1 : 0 }}>
      {end}
      {tools ? <Box ref={setViewTools} sx={{
        display: { xs: 'none', md: 'flex' }, '&:empty': { display: 'none' }, alignItems: 'center', gap: 0.5,
        // Divisorio fra «Salva vista» e gli strumenti.
        '&::before': end ? { content: '""', width: '1px', height: 20, bgcolor: 'divider', mx: 0.75 } : undefined,
      }} /> : null}
    </Box>
  ) : null

  if (numbers) {
    return (
      <Box sx={{ display: 'flex', alignItems: 'stretch', borderBottom: '1px solid', borderColor: 'divider', minHeight: { xs: 60, md: 72 } }}>
        {/* Le viste tengono la loro larghezza; a stringersi (e a sparire se non ci sta) è l'indicatore a destra. */}
        <Box role="tablist" aria-label="Viste" sx={{ display: 'flex', alignItems: 'stretch', minWidth: 0, overflowX: 'auto', scrollbarWidth: 'none', flex: '0 1 auto' }}>
          {tabs.map((t) => {
            const on = t.key === value
            const hasNum = t.count != null
            return (
              <ButtonBase key={t.key} role="tab" aria-selected={on} onClick={() => onChange(t.key)} sx={{
                position: 'relative', flex: 'none', display: 'grid', alignContent: 'center', justifyItems: 'start', gap: '1px', textAlign: 'left',
                px: { xs: 1.5, md: 1.75 }, py: 1, borderRight: '1px solid', borderColor: 'divider', color: 'text.primary',
                '&:hover': { bgcolor: 'archie.surface2' },
                '&.Mui-focusVisible': { boxShadow: (th: Theme) => `inset ${th.palette.archie.focusRing}` },
                '&::after': on ? { content: '""', position: 'absolute', left: 0, right: 0, bottom: -1, height: 2, bgcolor: 'primary.main' } : undefined,
              }}>
                <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: 0.5, fontSize: hasNum ? 12 : 12.5, fontWeight: on ? 650 : 550, color: on ? 'text.primary' : 'text.secondary', whiteSpace: 'nowrap' }}>
                  {t.label}{t.onRemove && on ? <RemoveView t={t} /> : null}
                </Box>
                {hasNum ? (
                  <Box component="span" sx={{ display: 'flex', alignItems: 'baseline', gap: 1, whiteSpace: 'nowrap' }}>
                    <Box component="b" sx={{ fontSize: { xs: 19, md: 22 }, fontWeight: 650, lineHeight: 1.15, letterSpacing: '-0.02em', fontVariantNumeric: 'tabular-nums', color: toneColor(t.tone, t.count) }}>{t.count}</Box>
                    {t.ctx ? <Box component="small" sx={{ fontSize: 11.5, color: 'text.secondary', '& b': { color: 'text.primary', fontWeight: 650 } }}>{t.ctx}</Box> : null}
                  </Box>
                ) : null}
              </ButtonBase>
            )
          })}
        </Box>
        {aside ? (
          <Box sx={{ display: { xs: 'none', lg: 'block' }, flex: '1 1 0', minWidth: 0, maxWidth: 340, ml: 'auto', containerType: 'inline-size' }}>
            <Box sx={{ display: 'grid', alignContent: 'center', height: '100%', pl: 2, pr: 1, py: 1, fontSize: 12, color: 'text.secondary', '@container (max-width: 190px)': { display: 'none' } }}>{aside}</Box>
          </Box>
        ) : null}
        <Box sx={{ ml: aside ? 0 : 'auto', display: 'flex', alignItems: 'center' }}>{endBox}</Box>
      </Box>
    )
  }

  return (
    <Box role="tablist" aria-label="Viste" sx={{
      display: 'flex', alignItems: 'center', gap: 0.5, px: 1.5, borderBottom: '1px solid', borderColor: 'divider',
      overflowX: 'auto', scrollbarWidth: 'none', minHeight: 44,
    }}>
      {tabs.map((t) => {
        const on = t.key === value
        const tc = toneColor(t.tone, t.count)
        return (
          <ButtonBase key={t.key} role="tab" aria-selected={on} onClick={() => onChange(t.key)} sx={{
            position: 'relative', height: 44, px: 1.25, gap: 0.75, fontSize: 13, fontWeight: 550, whiteSpace: 'nowrap',
            color: on ? 'text.primary' : 'text.secondary', '&:hover': { color: 'text.primary' },
            '&.Mui-focusVisible': { boxShadow: (th) => th.palette.archie.focusRing, borderRadius: '6px' },
            '&::after': on ? { content: '""', position: 'absolute', left: 8, right: 8, bottom: -1, height: 2, borderRadius: '2px 2px 0 0', bgcolor: 'primary.main' } : undefined,
          }}>
            {t.label}
            {t.count != null ? (
              <Box component="span" sx={{
                fontSize: 11, fontWeight: 600, lineHeight: '18px', px: 0.75, borderRadius: '5px', fontVariantNumeric: 'tabular-nums',
                bgcolor: tc ? tc.replace('.main', '.light') : on ? 'archie.field' : 'archie.neutralBg',
                color: tc ?? (on ? 'primary.main' : 'text.secondary'),
              }}>{t.count}</Box>
            ) : null}
            {t.onRemove && on ? <RemoveView t={t} /> : null}
          </ButtonBase>
        )
      })}
      {endBox}
    </Box>
  )
}

/** Titolo piccolo dell'indicatore a destra delle viste. */
export function ViewAsideLabel({ children }: { children: ReactNode }) {
  return <Box component="span" sx={{ fontSize: 12, fontWeight: 550, color: 'text.secondary', whiteSpace: 'nowrap', '& b': { color: 'text.primary', fontWeight: 650 } }}>{children}</Box>
}

/**
 * Indicatore a destra delle viste: ripartizione per cliente, tipo… (prime voci + «Altri»).
 * Un clic su una voce filtra l'elenco.
 */
export function ViewAsideBreakdown({ label, items, onPick, top = 3 }: {
  label: ReactNode
  items: { id: number | string; label: string; count: number }[]
  onPick?: (id: string) => void
  top?: number
}) {
  if (!items.length) return null
  const head = items.slice(0, top)
  const rest = items.slice(top).reduce((a, b) => a + b.count, 0)
  return (
    <>
      <ViewAsideLabel>{label}</ViewAsideLabel>
      <SegmentBar darkFirst compact
        parts={[
          ...head.map((c) => ({ key: String(c.id), label: c.label, value: c.count, display: String(c.count) })),
          ...(rest ? [{ key: 'altri', label: 'Altri', value: rest, display: String(rest) }] : []),
        ]}
        onPick={onPick ? (k) => { if (k !== 'altri') onPick(k) } : undefined} />
    </>
  )
}
