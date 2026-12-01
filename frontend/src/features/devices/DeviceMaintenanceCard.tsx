import { mtTargetQuery } from '../maintenance/mtTarget'
import { useNavigate } from 'react-router-dom'
import { Box } from '@mui/material'

import { CampoIcon, RecordEmpty, RecordLoader, RecordRow, RecordRows, RecordSection, SectionCount, useList } from '../../ui/campo'
import { daysLabel, dShort } from '../contracts/contractModel'
import { dueStateOf, scheduleText, type Result } from '../maintenance/mtModel'
import { ResultBadge } from '../maintenance/mtUi'
import type { EventRow, TodoRow } from '../../pages/maintenanceTypes'

type Member = {
  id: number; plan: number; plan_title: string; plan_is_active?: boolean; effective_due_date?: string | null
  schedule_type: string; interval_value?: number | null; interval_unit?: string | null; fixed_month?: number | null; fixed_day?: number | null
}

/** Card «Manutenzione» nella finestra del device (spec 2026-11-22): i piani che lo coprono,
 *  la prossima scadenza (o «fatta» se il ciclo è chiuso) e l'ultimo rapportino. */
export default function DeviceMaintenanceCard({ deviceId, onLeave }: { deviceId: number; onLeave?: () => boolean }) {
  const navigate = useNavigate()
  const members = useList<Member>('/maintenance-plan-devices/', { device: deviceId, page_size: 100 })
  const todo = useList<TodoRow>('/maintenance-plans/todo/', { target: 'device', device: deviceId, page_size: 100 })
  const events = useList<EventRow>('/maintenance-events/', { device: deviceId, ordering: '-performed_at', page_size: 50 })
  const go = (to: string) => { if (onLeave && onLeave()) return; navigate(to) }

  return (
    <RecordSection icon="wrench" title={<>Manutenzione<SectionCount n={members?.length ?? 0} /></>}>
      {!members || !todo ? <RecordLoader /> : !members.length ? <RecordEmpty>Nessun piano di manutenzione.</RecordEmpty> : (
        <RecordRows>
          {members.map((m) => {
            const t = todo.find((r) => r.plan_id === m.plan)
            const last = events?.find((e) => e.plan === m.plan)
            const s = t ? dueStateOf(t.next_due_date) : null
            return (
              <RecordRow key={m.id} lead={<CampoIcon name="wrench" size={18} />} title={m.plan_title}
                sub={<>{scheduleText(m)} · {t
                  ? <Box component="span" sx={{ color: s === 'overdue' ? 'error.main' : s === 'next30' ? 'warning.main' : 'inherit', fontWeight: s === 'later' ? 400 : 600 }}>{s === 'overdue' ? `scaduta ${daysLabel(t.next_due_date)}` : `entro il ${dShort(t.next_due_date)}`}</Box>
                  : m.plan_is_active === false ? 'piano non attivo' : 'fatta in questo ciclo'}</>}
                end={last ? <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, fontSize: 12, color: 'text.secondary', whiteSpace: 'nowrap' }}><ResultBadge result={last.result as Result} />{dShort(last.performed_at)}</Box> : <Box component="span" sx={{ fontSize: 12, color: 'text.disabled' }}>mai registrata</Box>}
                onClick={() => go(`/maintenance/plans?apri=${m.plan}&${mtTargetQuery('device')}`)} />
            )
          })}
        </RecordRows>
      )}
    </RecordSection>
  )
}
