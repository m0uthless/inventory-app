import * as React from 'react'

/**
 * Le pagine migrate al restyle hanno una testata propria (titolo + azione
 * primaria): chiamano `useOwnPageHeader()` e la shell smette di mostrare il
 * titolo automatico. Le altre pagine ricevono il titolo dalla shell.
 */
type State = { hidden: boolean; setHidden: (v: boolean) => void }

const Ctx = React.createContext<State>({ hidden: false, setHidden: () => {} })

/**
 * Posti della shell dove le pagine portano parti della testata (anteprima
 * th-base, proposta D): la linguetta del titolo e l'azione principale nella
 * barra in alto, gli strumenti della tabella nella riga delle viste.
 * Fuori dalla shell (test, telefono) i posti mancano e la testata resta nella pagina.
 */
type Slots = {
  tab: HTMLElement | null
  action: HTMLElement | null
  viewTools: HTMLElement | null
  setTab: (el: HTMLElement | null) => void
  setAction: (el: HTMLElement | null) => void
  setViewTools: (el: HTMLElement | null) => void
}

const noop = () => {}
const SlotsCtx = React.createContext<Slots>({ tab: null, action: null, viewTools: null, setTab: noop, setAction: noop, setViewTools: noop })

export function PageHeaderProvider({ children }: { children: React.ReactNode }) {
  const [hidden, setHidden] = React.useState(false)
  const value = React.useMemo(() => ({ hidden, setHidden }), [hidden])
  const [tab, setTab] = React.useState<HTMLElement | null>(null)
  const [action, setAction] = React.useState<HTMLElement | null>(null)
  const [viewTools, setViewTools] = React.useState<HTMLElement | null>(null)
  const slots = React.useMemo(() => ({ tab, action, viewTools, setTab, setAction, setViewTools }), [tab, action, viewTools])
  return <Ctx.Provider value={value}><SlotsCtx.Provider value={slots}>{children}</SlotsCtx.Provider></Ctx.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function usePageHeaderState() {
  return React.useContext(Ctx)
}

// eslint-disable-next-line react-refresh/only-export-components
export function usePageSlots() {
  return React.useContext(SlotsCtx)
}

/** Da chiamare nelle pagine che disegnano la propria testata. */
// eslint-disable-next-line react-refresh/only-export-components
export function useOwnPageHeader() {
  const { setHidden } = React.useContext(Ctx)
  React.useLayoutEffect(() => {
    setHidden(true)
    return () => setHidden(false)
  }, [setHidden])
}
