type From = { pathname?: unknown; search?: unknown; hash?: unknown }

/**
 * Dove tornare dopo il login: l'URL completo (path, query e hash) che
 * `RequireAuth` mette in `state.from`. Solo percorsi interni, mai `/login`.
 */
export function returnPathOf(state: unknown): string {
  const from = (state as { from?: From } | null)?.from
  const path = typeof from?.pathname === 'string' ? from.pathname : ''
  if (!path.startsWith('/') || path.startsWith('//') || path === '/login') return '/'
  const search = typeof from?.search === 'string' ? from.search : ''
  const hash = typeof from?.hash === 'string' ? from.hash : ''
  return `${path}${search}${hash}`
}
