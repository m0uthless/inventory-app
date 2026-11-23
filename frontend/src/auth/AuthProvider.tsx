import * as React from 'react'
import { api } from '@shared/api/client'
import { setUnauthorizedHandler, setIdleLockHandler, type IdleLockUserInfo } from '@shared/api/runtime'
import { createAuthBroadcast, type AuthBroadcast } from '@shared/auth/authBroadcast'
import { moduleForPerm } from '../modules/moduleRegistry'
import { redirectToLogin } from './returnPath'

export type Me = {
  id: number
  username: string
  email: string
  first_name: string
  last_name: string
  is_staff: boolean
  is_superuser: boolean
  last_login?: string | null
  date_joined?: string | null
  groups: string[]
  permissions: string[]
  /** Moduli spenti dalla pagina «Moduli» (vedi modules/moduleRegistry.ts). */
  disabled_modules?: string[]
  /** Modalità manutenzione attiva (Archie chiuso a chi non è superuser). */
  maintenance_active?: boolean
  /** Lato predefinito di Site Repository e Manutenzione (utente o gruppi, calcolato dal server). */
  default_asset_side?: 'inventory' | 'device'
  profile?: {
    avatar: string | null
    preferred_customer: number | null
    preferred_customer_name?: string | null
    leave_area?: number | null
    leave_area_label?: string | null
    gender?: 'M' | 'F' | null
    theme?: 'default' | 'blu' | 'indaco' | null
    color_mode?: 'light' | 'dark' | 'system' | null
  }
}

type AuthCtx = {
  me: Me | null
  loading: boolean
  refreshMe: () => Promise<void>
  login: (username: string, password: string) => Promise<void>
  logout: () => Promise<void>
  hasPerm: (perm: string) => boolean
  inGroup: (group: string) => boolean
  locked: boolean
  lock: () => void
  unlock: () => void
  /** 0.9.0: dati minimi utente dal 401 idle_lock, per la LockScreen quando
   * `me` è ancora vuoto (refresh di pagina prima di qualunque /me/ riuscita
   * in questa sessione del browser). */
  idleLockUser: IdleLockUserInfo | null
}

const AuthContext = React.createContext<AuthCtx | null>(null)

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = React.useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [me, setMe] = React.useState<Me | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [locked, setLocked] = React.useState(false)
  const [idleLockUser, setIdleLockUser] = React.useState<IdleLockUserInfo | null>(null)

  // Fix P2 9: sincronizza lock/unlock/logout con le altre schede della
  // stessa app aperte nello stesso browser (vedi shared/src/auth/authBroadcast.ts).
  const broadcastRef = React.useRef<AuthBroadcast | null>(null)

  React.useEffect(() => {
    const bc = createAuthBroadcast('archie-auth-sync', (msg) => {
      if (msg.type === 'lock') setLocked(true)
      else if (msg.type === 'unlock') setLocked(false)
      else if (msg.type === 'logout') {
        setMe(null)
        window.location.assign('/login')
      }
    })
    broadcastRef.current = bc
    return () => bc.close()
  }, [])

  const lock = React.useCallback(() => {
    setLocked(true)
    broadcastRef.current?.post({ type: 'lock' })
  }, [])
  const unlock = React.useCallback(() => {
    setLocked(false)
    broadcastRef.current?.post({ type: 'unlock' })
  }, [])
  React.useEffect(() => {
    setUnauthorizedHandler(() => {
      setMe(null)
      // Con ?next=: dopo il login si torna alla pagina (es. il rapportino dal telefono).
      redirectToLogin()
    })

    return () => setUnauthorizedHandler(null)
  }, [])

  React.useEffect(() => {
    setIdleLockHandler((userInfo) => {
      if (userInfo) setIdleLockUser(userInfo)
      lock()
    })
    return () => setIdleLockHandler(null)
  }, [lock])

  const refreshMe = React.useCallback(async () => {
    try {
      const res = await api.get<Me>('/me/')
      setMe(res.data)
      setIdleLockUser(null)
    } catch (err) {
      const axiosErr = err as { response?: { status?: number; data?: { code?: string } } }
      if (axiosErr.response?.status === 401 && axiosErr.response.data?.code === 'idle_lock') {
        // Sessione bloccata per inattività, non scaduta: non è un logout,
        // non tocchiamo `me`. L'interceptor axios ha già attivato lock().
        return
      }
      setMe(null)
    }
  }, [])

  React.useEffect(() => {
    ;(async () => {
      setLoading(true)
      try {
        // Set csrftoken cookie
        await api.get('/auth/csrf/')
        await refreshMe()
      } finally {
        setLoading(false)
      }
    })()
  }, [refreshMe])

  const login = React.useCallback(
    async (username: string, password: string) => {
      // Assicura csrftoken prima del POST
      await api.get('/auth/csrf/')
      await api.post('/auth/login/', { username, password, ambito: 'site-repo' })
      await refreshMe()
    },
    [refreshMe],
  )

  const logout = React.useCallback(async () => {
    try {
      await api.post('/auth/logout/')
    } finally {
      setMe(null)
      broadcastRef.current?.post({ type: 'logout' })
    }
  }, [])

  // Un modulo spento dalla pagina «Moduli» toglie i suoi permessi a chi non è
  // superuser (il backend risponde comunque 404 alle sue API).
  const hasPerm = React.useCallback(
    (perm: string) => {
      if (me?.is_superuser) return true
      const mod = moduleForPerm(perm)
      if (mod && (me?.disabled_modules ?? []).includes(mod)) return false
      return (me?.permissions || []).includes(perm)
    },
    [me],
  )

  const inGroup = React.useCallback(
    (group: string) => Boolean(me?.is_superuser || (me?.groups || []).includes(group)),
    [me],
  )

  return (
    <AuthContext.Provider
      value={{ me, loading, refreshMe, login, logout, hasPerm, inGroup, locked, lock, unlock, idleLockUser }}
    >
      {children}
    </AuthContext.Provider>
  )
}
