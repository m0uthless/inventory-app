import { lazy, Suspense, type ReactNode } from 'react'
import { createBrowserRouter, RouterProvider, Navigate } from 'react-router-dom'
import { Box, CircularProgress } from '@mui/material'
import { AppLayout } from './layout/AppLayout'
import { RequirePerm } from './auth/RequirePerm'
import { RequireAnyPerm } from './auth/RequireAnyPerm'
import { RequireSuperuser } from './modules/RequireSuperuser'
import { mobileRoutes } from './pages/m/mobileRoutes'

// Route-level code splitting (reduces the large Vite chunk warning)
const Login = lazy(() => import('./pages/Login'))
const Dashboard = lazy(() => import('./pages/Dashboard'))
const SiteRepository = lazy(() => import('./pages/SiteRepository'))
const Customers = lazy(() => import('./pages/Customers'))
const Sites = lazy(() => import('./pages/Sites'))
const Contacts = lazy(() => import('./pages/Contacts'))
const Inventory = lazy(() => import('./pages/Inventory'))
const Monitor = lazy(() => import('./pages/Monitor'))
const Devices = lazy(() => import('./pages/Devices'))
const Audit = lazy(() => import('./pages/Audit'))
const Maintenance = lazy(() => import('./pages/Maintenance'))
const MaintenancePlans = lazy(() => import('./pages/MaintenancePlans'))
const Rapportini = lazy(() => import('./pages/Rapportini'))
const Wiki = lazy(() => import('./features/wiki/bench/WikiBench'))
const WikiPageEditor = lazy(() => import('./features/wiki/bench/PageEditor'))
const WikiStats = lazy(() => import('./features/wiki/bench/HealthPage'))
const WikiQueries = lazy(() => import('./features/wiki/bench/QueryPage'))
const Text2Sql = lazy(() => import('./pages/Text2Sql'))
const Search = lazy(() => import('./pages/Search'))
const Trash = lazy(() => import('./pages/Trash'))
const Drive = lazy(() => import('./pages/Drive'))
const Profile = lazy(() => import('./pages/Profile'))
const Modules = lazy(() => import('./pages/Modules'))
const AppSettings = lazy(() => import('./pages/AppSettings'))
const Issues = lazy(() => import('./pages/Issues'))
const ServiceNowCases = lazy(() => import('./pages/ServiceNowCases'))
const ServiceNowDashboard = lazy(() => import('./pages/ServiceNowDashboard'))
const PianoFerie = lazy(() => import('./pages/PianoFerie'))
const AreaTasks = lazy(() => import('./pages/AreaTasks'))
const RimborsoSpese = lazy(() => import('./pages/RimborsoSpese'))
const RimborsoSpesePage = lazy(() => import('./pages/RimborsoSpesePage'))
const BugFeature = lazy(() => import('./pages/BugFeature'))
const PurchaseOrders = lazy(() => import('./pages/PurchaseOrders'))
const Contracts = lazy(() => import('./pages/Contracts'))
const ContractsValue = lazy(() => import('./pages/ContractsValue'))
const UsersAdmin = lazy(() => import('./pages/UsersAdmin'))
const PortalAccess = lazy(() => import('./pages/PortalAccess'))
const NotFound = lazy(() => import('./pages/NotFound'))

import { RequireAuth } from './auth/RequireAuth'

function PageLoader() {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
      <CircularProgress />
    </Box>
  )
}

function lazyEl(el: ReactNode) {
  return <Suspense fallback={<PageLoader />}>{el}</Suspense>
}

const router = createBrowserRouter([
  { path: '/login', element: lazyEl(<Login />) },
  // Telefono (rapportino firmato): fuori da AppLayout, con login, modulo e permesso.
  ...mobileRoutes,
  {
    path: '/',
    element: (
      <RequireAuth>
        <AppLayout />
      </RequireAuth>
    ),
    children: [
      { index: true, element: lazyEl(<Dashboard />) },

      {
        path: 'site-repository',
        element: (
          <RequireAnyPerm
            perms={[
              'inventory.view_inventory',
              'crm.view_customer',
              'crm.view_site',
              'crm.view_contact',
            ]}
          >
            {lazyEl(<SiteRepository />)}
          </RequireAnyPerm>
        ),
      },

      {
        path: 'site-repository-v2',
        element: <Navigate to="/site-repository" replace />,
      },

      {
        path: 'customers',
        element: <RequirePerm perm="crm.view_customer">{lazyEl(<Customers />)}</RequirePerm>,
      },
      {
        path: 'sites',
        element: <RequirePerm perm="crm.view_site">{lazyEl(<Sites />)}</RequirePerm>,
      },
      {
        path: 'contacts',
        element: <RequirePerm perm="crm.view_contact">{lazyEl(<Contacts />)}</RequirePerm>,
      },
      {
        path: 'inventory',
        element: <RequirePerm perm="inventory.view_inventory">{lazyEl(<Inventory />)}</RequirePerm>,
      },

      {
        path: 'monitors',
        element: <RequirePerm perm="inventory.view_monitor">{lazyEl(<Monitor />)}</RequirePerm>,
      },
      {
        path: 'devices',
        element: <RequirePerm perm="device.view_device">{lazyEl(<Devices />)}</RequirePerm>,
      },

      {
        path: 'audit',
        element: <RequirePerm perm="audit.view_auditevent">{lazyEl(<Audit />)}</RequirePerm>,
      },

      {
        path: 'trash',
        element: (
          <RequireAnyPerm
            perms={[
              'crm.view_customer',
              'crm.view_site',
              'crm.view_contact',
              'inventory.view_inventory',
              'maintenance.view_maintenanceplan',
              'maintenance.view_tech',
            ]}
          >
            {lazyEl(<Trash />)}
          </RequireAnyPerm>
        ),
      },

      {
        path: 'maintenance',
        element: (
          <RequireAnyPerm
            perms={[
              'maintenance.view_maintenanceplan',
              'maintenance.view_maintenanceevent',
              'maintenance.view_tech',
            ]}
          >
            {lazyEl(<Maintenance />)}
          </RequireAnyPerm>
        ),
      },
      {
        path: 'maintenance/plans',
        element: (
          <RequireAnyPerm perms={['maintenance.view_maintenanceplan']}>
            {lazyEl(<MaintenancePlans />)}
          </RequireAnyPerm>
        ),
      },
      {
        path: 'maintenance/rapportini',
        element: (
          <RequireAnyPerm perms={['maintenance.view_maintenanceevent']}>
            {lazyEl(<Rapportini />)}
          </RequireAnyPerm>
        ),
      },

      {
        path: 'wiki',
        element: <RequirePerm perm="wiki.view_wikipage">{lazyEl(<Wiki />)}</RequirePerm>,
      },
      {
        path: 'wiki/stats',
        element: <RequirePerm perm="wiki.view_wikipage">{lazyEl(<WikiStats />)}</RequirePerm>,
      },
      {
        path: 'wiki/queries',
        element: <RequirePerm perm="wiki.view_wikiquery">{lazyEl(<WikiQueries />)}</RequirePerm>,
      },
      {
        path: 'knowledge/sql',
        element: <RequirePerm perm="text2sql.use_text2sql">{lazyEl(<Text2Sql />)}</RequirePerm>,
      },
      {
        path: 'wiki/new',
        element: <RequirePerm perm="wiki.add_wikipage">{lazyEl(<WikiPageEditor />)}</RequirePerm>,
      },
      {
        path: 'wiki/:id/modifica',
        element: <RequirePerm perm="wiki.change_wikipage">{lazyEl(<WikiPageEditor />)}</RequirePerm>,
      },
      {
        // La pagina si apre nella finestra sopra il banco (Pagina V2).
        path: 'wiki/:id',
        element: <RequirePerm perm="wiki.view_wikipage">{lazyEl(<Wiki />)}</RequirePerm>,
      },

      {
        path: 'drive',
        element: (
          <RequireAnyPerm perms={['drive.view_drivefolder', 'drive.view_drivefile']}>
            {lazyEl(<Drive />)}
          </RequireAnyPerm>
        ),
      },

      { path: 'search', element: lazyEl(<Search />) },
      { path: 'profile', element: lazyEl(<Profile />) },
      {
        path: 'issues',
        element: <RequirePerm perm="issues.view_issue">{lazyEl(<Issues />)}</RequirePerm>,
      },
      {
        path: 'servicenow-cases',
        element: <RequirePerm perm="servicenow.view_servicenowcase">{lazyEl(<ServiceNowCases />)}</RequirePerm>,
      },
      {
        path: 'servicenow-dashboard',
        element: <RequirePerm perm="servicenow.view_servicenowcase">{lazyEl(<ServiceNowDashboard />)}</RequirePerm>,
      },
      // Statistiche e Assenze tecnici sono confluite nella Dashboard casi.
      { path: 'servicenow-stats', element: <Navigate to="/servicenow-dashboard" replace /> },
      { path: 'servicenow-absences', element: <Navigate to="/servicenow-dashboard" replace /> },
      {
        path: 'piano-ferie',
        element: <RequireAuth>{lazyEl(<PianoFerie />)}</RequireAuth>,
      },
      {
        path: 'tasks',
        element: <RequireAuth>{lazyEl(<AreaTasks />)}</RequireAuth>,
      },
      {
        path: 'rimborso-spese',
        element: <RequirePerm perm="expenses.view_expensereport">{lazyEl(<RimborsoSpese />)}</RequirePerm>,
      },
      {
        path: 'rimborso-spese/:id',
        element: <RequirePerm perm="expenses.view_expensereport">{lazyEl(<RimborsoSpesePage />)}</RequirePerm>,
      },
      {
        path: 'purchase-orders',
        element: <RequirePerm perm="purchaseorders.view_purchaseorderentry">{lazyEl(<PurchaseOrders />)}</RequirePerm>,
      },
      {
        path: 'contracts',
        element: <RequirePerm perm="contracts.view_contract">{lazyEl(<Contracts />)}</RequirePerm>,
      },
      {
        path: 'contracts/valore',
        element: <RequirePerm perm="contracts.view_contract_value">{lazyEl(<ContractsValue />)}</RequirePerm>,
      },
      { path: 'bug-feature', element: <RequirePerm perm="feedback.view_reportrequest">{lazyEl(<BugFeature />)}</RequirePerm> },
      { path: 'bug-feature/resolved', element: <RequirePerm perm="feedback.view_reportrequest">{lazyEl(<BugFeature />)}</RequirePerm> },
      {
        path: 'utenti',
        element: <RequirePerm perm="core.manage_users">{lazyEl(<UsersAdmin />)}</RequirePerm>,
      },
      {
        path: 'accesso-portal',
        element: <RequirePerm perm="core.manage_users">{lazyEl(<PortalAccess />)}</RequirePerm>,
      },
      { path: 'moduli', element: <RequireSuperuser>{lazyEl(<Modules />)}</RequireSuperuser> },
      { path: 'impostazioni', element: lazyEl(<AppSettings />) },
      { path: '*', element: lazyEl(<NotFound />) },
    ],
  },
])

export default function App() {
  return <RouterProvider router={router} />
}
