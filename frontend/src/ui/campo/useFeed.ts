import * as React from 'react'

export type FeedFilter = 'all' | 'cm' | 'ev'
export type FeedItem<C, E> = { kind: 'cm'; at: string; c: C } | { kind: 'ev'; at: string; e: E }

/** Mette in fila commenti ed eventi e tiene il filtro; si azzera quando cambia `resetKey` (il record). */
export function useFeed<C extends { created_at: string }, E extends { created_at: string }>(comments: C[], events: E[], resetKey: unknown) {
  const [filter, setFilter] = React.useState<FeedFilter>('all')
  React.useEffect(() => { setFilter('all') }, [resetKey])
  const items: FeedItem<C, E>[] = [
    ...comments.map((c) => ({ kind: 'cm' as const, at: c.created_at, c })),
    ...events.map((e) => ({ kind: 'ev' as const, at: e.created_at, e })),
  ].sort((a, b) => a.at.localeCompare(b.at))
  return { items, shown: items.filter((i) => filter === 'all' || i.kind === filter), filter, setFilter, counts: { all: items.length, cm: comments.length, ev: events.length } }
}
