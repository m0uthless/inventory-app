import * as React from 'react'
import type { ReactNode } from 'react'
import { Box, ButtonBase } from '@mui/material'
import type { Theme } from '@mui/material/styles'
import { keyframes } from '@mui/system'
import { useHeaderSlots } from './PageHead'
import { SegmentBar } from './KpiStrip'
import { CampoIcon, type CampoIconName } from './CampoIcon'

/** Colore di stato di una vista (gli stessi dei badge): tinta, tacche, filigrana e barretta. */
export type ViewState = 'neutral' | 'info' | 'warning' | 'success' | 'error' | 'muted'
const STATE: Record<ViewState, { fg: string; bg: string; strong: boolean }> = {
  neutral: { fg: 'text.secondary', bg: 'archie.neutralBg', strong: false },
  muted: { fg: 'text.disabled', bg: 'archie.neutralBg', strong: false },
  info: { fg: 'info.main', bg: 'info.light', strong: true },
  warning: { fg: 'warning.main', bg: 'warning.light', strong: true },
  success: { fg: 'success.main', bg: 'success.light', strong: true },
  error: { fg: 'error.main', bg: 'error.light', strong: true },
}
const grow = keyframes`from { transform: scaleX(0); } to { transform: scaleX(1); }`
const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Il numero conta da zero quando la vista compare (non con «riduci animazioni»). */
function CountUp({ value }: { value: number }) {
  const [shown, setShown] = React.useState(() => (reduced() ? value : 0))
  React.useEffect(() => {
    if (reduced()) { setShown(value); return }
    let raf = 0
    const t0 = performance.now()
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / 700)
      setShown(Math.round(value * (1 - Math.pow(1 - p, 3))))
      if (p < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [value])
  return <>{shown}</>
}

export type ViewTab = {
  key: string
  label: string
  count?: number | null
  /** alert: conteggio in rosso (scadute); warn: in arancio (da ripassare). */
  tone?: 'default' | 'alert' | 'warn'
  /** Riga breve accanto al numero, solo con `numbers` (es. «1 oggi · 3 entro 7 gg»). */
  ctx?: ReactNode
  onRemove?: () => void
  /** Stato della vista: la vista scelta ne prende la tinta, e colora tacche, filigrana e barretta. */
  state?: ViewState
  /** Simbolo in filigrana nella vista (si muove al passaggio del mouse). */
  icon?: CampoIconName
  /** Passo del flusso (0-3): quattro tacche davanti al nome, come nei badge di stato. */
  step?: number
  /** Quota (0-1) mostrata come barretta sotto il numero (es. euro dell'anno in questo stato). */
  share?: number
  /** Piccolo richiamo accanto al nome (es. «sollecita», «rinnova»). */
  nudge?: { label: string; tone: 'warning' | 'error' }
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
  /** Con `numbers`: frecce fra le viste che sono passi consecutivi di un flusso (`step`). */
  flow?: boolean
  /** L'indicatore a destra non sparisce quando lo spazio è poco (contiene un comando, es. l'anno). */
  asideKeep?: boolean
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
export function ViewTabs({ tabs, value, onChange, end, tools = true, numbers, aside, flow, asideKeep }: Props) {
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
          {tabs.map((t, i) => {
            const on = t.key === value
            const hasNum = t.count != null
            const sc = t.state ? STATE[t.state] : null
            const next = tabs[i + 1]
            const arrow = flow && t.step != null && next?.step === t.step + 1
            return (
              <React.Fragment key={t.key}>
              <ButtonBase role="tab" aria-selected={on} onClick={() => onChange(t.key)} sx={{
                position: 'relative', flex: 'none', display: 'grid', alignContent: 'center', justifyItems: 'start', gap: '1px', textAlign: 'left', overflow: 'hidden',
                px: { xs: 1.5, md: 1.75 }, pr: t.icon ? { xs: 1.5, md: 2.5 } : undefined, py: 1, pb: t.share != null ? 2.5 : 1,
                borderRight: '1px solid', borderColor: 'divider', color: 'text.primary', transition: 'background-color .18s ease',
                bgcolor: on && sc ? sc.bg : 'transparent',
                '&:hover': { bgcolor: on && sc ? sc.bg : 'archie.surface2' },
                '&:hover .vt-wm': { opacity: 0.2, transform: 'translate(-8px, -4px) rotate(-12deg) scale(1.18)' },
                '&.Mui-focusVisible': { boxShadow: (th: Theme) => `inset ${th.palette.archie.focusRing}` },
                '&::after': on ? { content: '""', position: 'absolute', left: 0, right: 0, bottom: -1, height: 2, bgcolor: sc ? sc.fg : 'primary.main' } : undefined,
                '@media (prefers-reduced-motion: reduce)': { '& .vt-wm': { transition: 'none' }, '& .vt-bar': { animation: 'none' } },
              }}>
                {t.icon ? (
                  <Box className="vt-wm" aria-hidden sx={{
                    display: { xs: 'none', md: 'block' }, position: 'absolute', right: 8, top: '50%', mt: '-20px', color: sc?.fg ?? 'primary.main',
                    opacity: on ? 0.18 : 0.09, transition: 'opacity .2s ease, transform .45s cubic-bezier(.34,1.56,.64,1)', pointerEvents: 'none',
                  }}><CampoIcon name={t.icon} size={40} /></Box>
                ) : null}
                <Box component="span" sx={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 0.5, fontSize: hasNum ? 12 : 12.5, fontWeight: on ? 650 : 550, color: on ? 'text.primary' : 'text.secondary', whiteSpace: 'nowrap' }}>
                  {t.step != null && sc ? (
                    <Box component="span" aria-hidden sx={{ display: 'inline-flex', gap: '2px', mr: 0.25 }}>
                      {[0, 1, 2, 3].map((k) => <Box key={k} component="i" sx={{ width: 5, height: 9, borderRadius: '1.5px', bgcolor: sc.fg, opacity: k <= (t.step ?? 0) ? 1 : 0.22 }} />)}
                    </Box>
                  ) : null}
                  {t.label}
                  {t.nudge ? (
                    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, ml: 0.25, px: 0.625, borderRadius: '4px', fontSize: 10.5, fontWeight: 650, lineHeight: '16px',
                      color: `${t.nudge.tone}.main`, bgcolor: `${t.nudge.tone}.light`, '&::before': { content: '""', width: 6, height: 6, borderRadius: '50%', bgcolor: 'currentColor' } }}>{t.nudge.label}</Box>
                  ) : null}
                  {t.onRemove && on ? <RemoveView t={t} /> : null}
                </Box>
                {hasNum ? (
                  <Box component="span" sx={{ position: 'relative', display: 'flex', alignItems: 'baseline', gap: 1, whiteSpace: 'nowrap' }}>
                    <Box component="b" sx={{ fontSize: { xs: 19, md: 22 }, fontWeight: 650, lineHeight: 1.15, letterSpacing: '-0.02em', fontVariantNumeric: 'tabular-nums',
                      color: toneColor(t.tone, t.count) ?? (sc?.strong && (on || flow) ? sc.fg : undefined) }}>{sc ? <CountUp value={t.count ?? 0} /> : t.count}</Box>
                    {t.ctx ? <Box component="small" sx={{ fontSize: 11.5, color: 'text.secondary', '& b': { color: 'text.primary', fontWeight: 650 } }}>{t.ctx}</Box> : null}
                  </Box>
                ) : null}
                {t.share != null ? (
                  <Box aria-hidden sx={{ position: 'absolute', left: { xs: 12, md: 14 }, right: t.icon ? 34 : 14, bottom: 9, height: 4, borderRadius: 2, bgcolor: 'archie.neutralBg', overflow: 'hidden' }}>
                    <Box className="vt-bar" sx={{ height: '100%', width: `${Math.max(3, Math.round(Math.min(1, t.share) * 100))}%`, borderRadius: 2, bgcolor: sc?.fg ?? 'primary.main', transformOrigin: 'left', animation: `${grow} .9s cubic-bezier(.2,.8,.2,1) both` }} />
                  </Box>
                ) : null}
              </ButtonBase>
              {arrow ? (
                <Box aria-hidden sx={{ position: 'relative', width: 0, zIndex: 2, alignSelf: 'center', display: { xs: 'none', md: 'block' } }}>
                  <Box sx={{ position: 'absolute', left: -11, top: -11, width: 22, height: 22, display: 'grid', placeItems: 'center', borderRadius: '50%', bgcolor: 'background.paper', border: '1px solid', borderColor: 'divider', color: 'text.disabled' }}>
                    <CampoIcon name="chevR" size={12} />
                  </Box>
                </Box>
              ) : null}
              </React.Fragment>
            )
          })}
        </Box>
        {aside ? (
          asideKeep ? (
            <Box sx={{ display: { xs: 'none', md: 'grid' }, flex: '0 0 auto', alignContent: 'center', ml: 'auto', pl: 2, pr: 1, py: 1, fontSize: 12, color: 'text.secondary' }}>{aside}</Box>
          ) : (
          <Box sx={{ display: { xs: 'none', lg: 'block' }, flex: '1 1 0', minWidth: 0, maxWidth: 340, ml: 'auto', containerType: 'inline-size' }}>
            <Box sx={{ display: 'grid', alignContent: 'center', height: '100%', pl: 2, pr: 1, py: 1, fontSize: 12, color: 'text.secondary', '@container (max-width: 150px)': { display: 'none' } }}>{aside}</Box>
          </Box>
          )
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
