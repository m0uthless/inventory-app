import * as React from 'react'
import { Box, ButtonBase, TextField, Typography, type TextFieldProps } from '@mui/material'

import type { ReportDraft } from '../reportDraft'

/** Props comuni dei passi: la bozza, la modifica, gli errori da mostrare. */
export type StepProps = {
  d: ReportDraft
  set: (patch: Partial<ReportDraft>) => void
  errors: Partial<Record<keyof ReportDraft, string>>
}

export function StepTitle({ children, hint }: { children: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <Box sx={{ mb: 2 }}>
      <Typography component="h2" sx={{ fontSize: 20, fontWeight: 650, letterSpacing: '-0.01em' }}>{children}</Typography>
      {hint ? <Typography sx={{ fontSize: 13, color: 'text.secondary', mt: 0.25 }}>{hint}</Typography> : null}
    </Box>
  )
}

export function Label({ children, htmlFor, optional }: { children: React.ReactNode; htmlFor?: string; optional?: boolean }) {
  return (
    <Box component={htmlFor ? 'label' : 'div'} htmlFor={htmlFor} sx={{ display: 'block', fontSize: 13, fontWeight: 600, mb: 0.75 }}>
      {children}
      {optional ? <Box component="span" sx={{ fontWeight: 400, color: 'text.secondary' }}> · facoltativo</Box> : null}
    </Box>
  )
}

/** Campo di testo a tutta larghezza, alto abbastanza per il dito. */
export function Field({ id, label, optional, error, helperText, ...rest }: Omit<TextFieldProps, 'error'> & { id: string; label: string; optional?: boolean; error?: string }) {
  return (
    <Box>
      <Label htmlFor={id} optional={optional}>{label}</Label>
      <TextField id={id} fullWidth {...rest} error={Boolean(error)} helperText={error ?? helperText}
        sx={{ '& .MuiInputBase-root': { minHeight: 48, fontSize: 16 } }} />
    </Box>
  )
}

/** Scelta singola a righe grandi (≥ 48 px), una colonna o una riga di N. */
export function BigChoice<T extends string>({ label, options, value, onChange, columns = 1 }: {
  label: string
  options: { value: T; label: string; tone?: 'success' | 'warning' | 'error' }[]
  value: T
  onChange: (v: T) => void
  columns?: number
}) {
  return (
    <Box>
      <Label>{label}</Label>
      <Box role="radiogroup" aria-label={label} sx={{ display: 'grid', gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap: 1 }}>
        {options.map((o) => {
          const on = o.value === value
          const main = o.tone ? `${o.tone}.main` : 'primary.main'
          return (
            <ButtonBase key={o.value} role="radio" aria-checked={on} onClick={() => onChange(o.value)} sx={{
              minHeight: 48, px: 1.75, justifyContent: columns === 1 ? 'flex-start' : 'center', textAlign: columns === 1 ? 'left' : 'center',
              borderRadius: '10px', border: '1px solid', fontSize: 15, fontWeight: on ? 650 : 500,
              borderColor: on ? main : 'divider', bgcolor: on ? (o.tone ? `${o.tone}.light` : 'archie.field') : 'background.paper',
              color: on ? main : 'text.primary', boxShadow: (t) => (on ? `inset 0 0 0 1px ${o.tone ? t.palette[o.tone].main : t.palette.primary.main}` : 'none'),
              '&.Mui-focusVisible': { boxShadow: (t) => t.palette.archie.focusRing },
            }}>
              {o.label}
            </ButtonBase>
          )
        })}
      </Box>
    </Box>
  )
}
