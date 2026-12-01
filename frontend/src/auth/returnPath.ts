type From = { pathname?: unknown; search?: unknown; hash?: unknown }
type Where = { pathname: string; search?: string; hash?: string }

/** Solo percorsi interni: `/…`, mai `//host`, `/\host`, uno schema o la pagina di login stessa. */
function safePath(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.startsWith('/')) return null
  if (raw.startsWith('//') || raw.startsWith('/\\') || [...raw].some((c) => c.charCodeAt(0) < 32)) return null
  if (raw === '/login' || raw.startsWith('/login?') || raw.startsWith('/login#') || raw.startsWith('/login/')) return null
  return raw
}

/**
 * Dove tornare dopo il login: l'URL completo (path, query e hash) che
 * `RequireAuth` mette in `state.from`, oppure `?next=` messo dal 401 globale
 * (sessione scaduta: la pagina si ricarica e lo state si perde). Altrimenti `/`.
 */
export function returnPathOf(state: unknown, search = ''): string {
  const from = (state as { from?: From } | null)?.from
  if (from && typeof from.pathname === 'string') {
    const s = typeof from.search === 'string' ? from.search : ''
    const h = typeof from.hash === 'string' ? from.hash : ''
    const p = safePath(`${from.pathname}${s}${h}`)
    if (p) return p
  }
  let next: string | null = null
  try { next = new URLSearchParams(search).get('next') } catch { /* niente */ }
  return safePath(next) ?? '/'
}

/** `/login?next=<pagina corrente>`; già sul login resta `/login`. */
export function loginUrlFor(where: Where): string {
  const here = `${where.pathname}${where.search ?? ''}${where.hash ?? ''}`
  const p = safePath(here)
  return p && p !== '/' ? `/login?next=${encodeURIComponent(p)}` : '/login'
}

/** Navigazione «dura» verso il login; oggetto a parte così i test possono intercettarla. */
export const loginNavigation = {
  assign: (url: string) => window.location.assign(url),
}

/** Sessione scaduta: al login, ricordando la pagina in cui si era. */
export function redirectToLogin() {
  loginNavigation.assign(loginUrlFor(window.location))
}
