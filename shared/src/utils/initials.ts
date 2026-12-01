/*
 * Iniziali per gli avatar: solo lettere e cifre, così «Archie (root)» dà «AR» e non «A(».
 * `pick`: «first-two» = prime due parole (Anna Maria Rossi → AM), «first-last» = prima e ultima (→ AR).
 * Una parola sola dà la sua iniziale (o le prime due lettere con `singleTwo`).
 */
export function nameInitials(
  name?: string | null,
  opts: { fallback?: string; pick?: 'first-two' | 'first-last'; singleTwo?: boolean } = {},
): string {
  const { fallback = '?', pick = 'first-two', singleTwo = false } = opts
  const parts = (name ?? '').split(/\s+/).map((x) => x.replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean)
  if (!parts.length) return fallback
  if (parts.length === 1) return (singleTwo ? parts[0].slice(0, 2) : parts[0][0]).toUpperCase()
  return (parts[0][0] + (pick === 'first-last' ? parts[parts.length - 1][0] : parts[1][0])).toUpperCase()
}

/** Iniziali di un utente da nome e cognome, altrimenti dallo username. */
export function userInitials(u: { first_name?: string | null; last_name?: string | null; username?: string | null } | null | undefined, fallback = '?'): string {
  const full = [u?.first_name, u?.last_name].filter(Boolean).join(' ')
  return nameInitials(full || u?.username, { fallback })
}
