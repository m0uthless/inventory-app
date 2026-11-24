import { lazy, Suspense } from 'react'
import type { RouteObject } from 'react-router-dom'
import { Box, CircularProgress } from '@mui/material'

import { RequireAuth } from '../../auth/RequireAuth'
import { RequirePerm } from '../../auth/RequirePerm'
import { ModuleGate } from '../../modules/ModuleGate'

import ReportEntry from './ReportEntry'

const MaintenanceReportMobile = lazy(() => import('./MaintenanceReportMobile'))

const loader = <Box sx={{ display: 'grid', placeItems: 'center', py: 6 }}><CircularProgress /></Box>
const page = (
  <Suspense fallback={loader}>
    <MaintenanceReportMobile />
  </Suspense>
)

// Rapportino della manutenzione: login, modulo Manutenzione acceso (ModuleGate, che altrove applica AppLayout)
// e permesso di registrare rapportini.
const maintenancePage = (
  <ModuleGate>
    <RequirePerm perm="maintenance.add_maintenanceevent">{page}</RequirePerm>
  </ModuleGate>
)

// Telefono, fuori da AppLayout. L'ingresso dal PO (`/m/rapportino/po/:id`) segue il modulo Purchase Order
// (ModuleGate lo ricava dal percorso) e non chiede permessi: basta essere l'assegnatario, il server lo controlla.
const entryPage = <RequireAuth><ReportEntry page={page} /></RequireAuth>
const maintenanceRoute = <RequireAuth>{maintenancePage}</RequireAuth>
const poPage = <RequireAuth><ModuleGate>{page}</ModuleGate></RequireAuth>

/** Rotte `/m/...` (rapportino firmato dal telefono, spec 2026-11-23 e 2026-11-24). */
export const mobileRoutes: RouteObject[] = [
  { path: '/m/rapportino', element: entryPage },
  { path: '/m/rapportino/po/:requestId', element: poPage },
  { path: '/m/rapportino/:planId/:target/:targetId', element: maintenanceRoute },
]
