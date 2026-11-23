import { lazy, Suspense } from 'react'
import type { RouteObject } from 'react-router-dom'
import { Box, CircularProgress } from '@mui/material'

import { RequireAuth } from '../../auth/RequireAuth'
import { RequirePerm } from '../../auth/RequirePerm'
import { ModuleGate } from '../../modules/ModuleGate'

const MaintenanceReportMobile = lazy(() => import('./MaintenanceReportMobile'))

// Pagine per il telefono, fuori da AppLayout: login, modulo Manutenzione acceso
// (ModuleGate, che altrove applica AppLayout) e permesso di registrare rapportini.
const reportPage = (
  <RequireAuth>
    <ModuleGate>
      <RequirePerm perm="maintenance.add_maintenanceevent">
        <Suspense fallback={<Box sx={{ display: 'grid', placeItems: 'center', py: 6 }}><CircularProgress /></Box>}>
          <MaintenanceReportMobile />
        </Suspense>
      </RequirePerm>
    </ModuleGate>
  </RequireAuth>
)

/** Rotte `/m/...` (rapportino firmato dal telefono, spec 2026-11-23). */
export const mobileRoutes: RouteObject[] = [
  { path: '/m/rapportino', element: reportPage },
  { path: '/m/rapportino/:planId/:target/:targetId', element: reportPage },
]
