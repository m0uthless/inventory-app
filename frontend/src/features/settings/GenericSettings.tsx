import { Box, TextField, Typography } from '@mui/material'

import { parseLines, type AppSettingRow, type SettingValue } from './appSettingsApi'
import { rowError } from './settingRules'

const help = { fontSize: 11.5, color: 'text.secondary' } as const

/** Una voce delle Impostazioni con il rendering generico (spec 2026-11-23): numero con unità o elenco. */
export function GenericSettingRow({ row, value, onChange }: { row: AppSettingRow; value: SettingValue | undefined; onChange: (v: SettingValue) => void }) {
  const err = rowError(row, value)
  if (row.kind === 'lines') {
    const items = parseLines(String(value ?? ''))
    return (
      <Box sx={{ display: 'grid', gap: 0.75 }}>
        <TextField label={row.label} multiline minRows={3} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} error={Boolean(err)} />
        <Typography sx={{ ...help, ...(err ? { color: 'error.main', fontWeight: 600 } : {}) }} role={err ? 'alert' : undefined}>
          {err ?? `${row.help ? `${row.help} ` : ''}${items.length} ${items.length === 1 ? 'voce' : 'voci'}.`}
        </Typography>
      </Box>
    )
  }
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'minmax(0, 1fr) 180px' }, gap: { xs: 0.75, sm: 2 }, alignItems: 'center' }}>
      <Box>
        <Typography component="label" htmlFor={`set-${row.key}`} sx={{ fontSize: 12.5, fontWeight: 600 }}>{row.label}</Typography>
        {row.help ? <Typography sx={help}>{row.help}</Typography> : null}
      </Box>
      <Box>
        <TextField id={`set-${row.key}`} type="number" size="small" fullWidth value={value ?? ''} error={Boolean(err)}
          onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}
          slotProps={{ htmlInput: { min: row.min ?? undefined, max: row.max ?? undefined }, input: { endAdornment: row.unit ? <Typography component="span" sx={{ fontSize: 12.5, color: 'text.secondary', whiteSpace: 'nowrap', ml: 1 }}>{row.unit}</Typography> : undefined } }} />
        {err ? <Typography role="alert" sx={{ ...help, color: 'error.main', fontWeight: 600, mt: 0.5 }}>{err}</Typography> : null}
      </Box>
    </Box>
  )
}
