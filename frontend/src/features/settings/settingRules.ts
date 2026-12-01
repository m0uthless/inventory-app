import { parseLines, type AppSettingRow, type SettingValue } from './appSettingsApi'

/** Voce «int» fuori dai limiti (o non intera): messaggio da mostrare, null se va bene. */
export function intError(row: AppSettingRow, v: SettingValue | undefined): string | null {
  const n = Number(v)
  const lo = row.min ?? -Infinity
  const hi = row.max ?? Infinity
  if (String(v ?? '').trim() === '' || !Number.isInteger(n) || n < lo || n > hi) return `Tra ${row.min} e ${row.max}${row.unit ? ` ${row.unit}` : ''}.`
  return null
}

/** Errore di una voce generica (int o elenco), null se va bene. */
export function rowError(row: AppSettingRow, v: SettingValue | undefined): string | null {
  if (row.kind === 'int') return intError(row, v)
  if (row.kind === 'lines') {
    const items = parseLines(String(v ?? ''))
    if (!items.length) return 'Serve almeno una voce.'
    if (row.max != null && items.length > row.max) return `Al massimo ${row.max} voci.`
  }
  return null
}
