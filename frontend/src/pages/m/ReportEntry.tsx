import type * as React from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { RequirePerm } from '../../auth/RequirePerm'
import { ModuleGate } from '../../modules/ModuleGate'
import { useModules } from '../../modules/useModules'

/**
 * `/m/rapportino`: chi ha i permessi di manutenzione la vede come sempre (con «Richieste per te» in più);
 * chi non li ha entra comunque se il modulo Purchase Order è acceso, e vede solo le sue richieste
 * (se non ne può averne, la chiamata fallisce e la pagina mostra il 403).
 */
export default function ReportEntry({ page }: { page: React.ReactElement }) {
  const { hasPerm } = useAuth()
  const { isHidden } = useModules()
  if (!hasPerm('maintenance.add_maintenanceevent') && !isHidden('purchase_orders')) return page
  return (
    <ModuleGate>
      <RequirePerm perm="maintenance.add_maintenanceevent">{page}</RequirePerm>
    </ModuleGate>
  )
}

