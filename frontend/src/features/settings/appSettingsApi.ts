import { api } from '@shared/api/client'

export type SettingValue = string | number
export type AppSettingRow = { key: string; label: string; kind: 'emails' | 'int' | 'lines'; value: SettingValue | string[]; default: SettingValue | string[]; min: number | null; max: number | null; unit?: string; help?: string }
export type AppSettingsSection = { key: string; label: string; help?: string; settings: AppSettingRow[] }
export type AppSettingsData = { sections: AppSettingsSection[] }

export const appSettingsApi = {
  get: async () => (await api.get<AppSettingsData>('/app-settings/')).data,
  patch: async (values: Record<string, SettingValue>) => (await api.patch<AppSettingsData>('/app-settings/', values)).data,
  testContractEmail: async () => (await api.post<{ sent_to: string[] }>('/app-settings/contracts/test-email/')).data,
}

/** Valori per chiave; gli elenchi («lines») come testo, una voce per riga. */
export const settingValues = (d: AppSettingsData): Record<string, SettingValue> =>
  Object.fromEntries(d.sections.flatMap((s) => s.settings.map((x) => [x.key, Array.isArray(x.value) ? x.value.join('\n') : x.value])))

/** Voci di un elenco «lines»: spazi tolti, righe vuote e doppioni (senza maiuscole) scartati, come il server. */
export function parseLines(raw: string): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const line of raw.split('\n')) {
    const v = line.trim()
    if (v && !seen.has(v.toLowerCase())) { seen.add(v.toLowerCase()); out.push(v) }
  }
  return out
}
