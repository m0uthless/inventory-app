import * as React from 'react'
import { Box, Button, IconButton, Link, ListItemIcon, Menu, MenuItem, Tooltip, Typography } from '@mui/material'
import { copyToClipboard } from '@shared/utils/clipboard'
import { useToast } from '@shared/ui/toast'
import {
  BandChip, BandProp, CampoIcon, RecordModal, RecordSection, bandButtonSx, bandSolidSx, recordMono as mono, type DetailMenuItem,
} from '../../ui/campo'
import { formatOpenedAt, type ServiceNowCaseRow } from './snModel'

/*
 * Finestra del caso ServiceNow (anteprima design-previews/rst-base.html › ServiceNow): è una registrazione, non
 * una gestione (niente stato da cambiare). «Apri in ServiceNow» come azione principale; le proprietà si leggono nella
 * testata (niente card «Dati»), sotto descrizione e screenshot. «Modifica» (⋯) apre il dialogo del caso, che conosce i type per categoria, i tecnici
 * assenti e lo screenshot.
 */
export default function CaseDetailCard({ c, busy, canChange, canDelete, menu, position, onPrev, onNext, onClose, onEdit, onDelete, onRestore }: {
  c: ServiceNowCaseRow; busy: boolean; canChange: boolean; canDelete: boolean; menu: DetailMenuItem[]
  position?: string; onPrev?: () => void; onNext?: () => void; onClose: () => void; onEdit: () => void; onDelete: () => void; onRestore: () => void
}) {
  const toast = useToast()
  const deleted = Boolean(c.deleted_at)
  const [el, setEl] = React.useState<HTMLElement | null>(null)
  React.useEffect(() => setEl(null), [c.id])
  const opened = formatOpenedAt(c)
  const item = (icon: React.ReactNode, label: string, onClick: () => void, opts: { disabled?: boolean; danger?: boolean } = {}) => (
    <MenuItem key={label} disabled={opts.disabled} onClick={() => { setEl(null); onClick() }} sx={opts.danger ? { color: 'error.main' } : undefined}>
      <ListItemIcon sx={opts.danger ? { color: 'error.main' } : undefined}>{icon}</ListItemIcon>{label}
    </MenuItem>
  )

  return (
    <RecordModal open onClose={onClose} ariaLabel={`Caso ${c.number}`} compact
      watermark={c.number || undefined}
      title={c.account}
      status={deleted ? <BandChip>Nel cestino</BandChip> : undefined}
      subtitle={<Box component="span" sx={{ ...mono, fontSize: 12 }}>{c.number}</Box>}
      tags={<>
        {/* Le proprietà del caso stanno qui (niente card «Dati»): è una registrazione, si leggono; si cambiano da «Modifica…». */}
        {c.case_type_label ? <BandProp label="Type">type <b>{c.case_type_label}</b></BandProp> : null}
        <BandProp label="Categoria">categoria <b>{c.category_label}</b></BandProp>
        <BandProp label="Assegnato a" tone={c.assigned_to_full_name ? undefined : 'warning'}>{c.assigned_to_full_name ? <>assegnato a <b>{c.assigned_to_full_name}</b></> : <b>da assegnare</b>}</BandProp>
        {opened ? <BandProp label="Aperto il">aperto il <b>{opened}</b></BandProp> : null}
        {c.screenshot_url ? <BandProp label="Screenshot">con screenshot</BandProp> : null}
      </>}
      position={position} onPrev={onPrev} onNext={onNext}
      actions={<>
        {deleted ? (canChange ? <Button variant="outlined" disabled={busy} onClick={onRestore} startIcon={<CampoIcon name="restore" size={15} />} sx={{ ...bandButtonSx, ...bandSolidSx }}>Ripristina</Button> : null)
          : c.external_url ? <Button variant="outlined" component="a" href={c.external_url} target="_blank" rel="noopener noreferrer" startIcon={<CampoIcon name="arrowR" size={15} />} sx={{ ...bandButtonSx, ...bandSolidSx }}>Apri in ServiceNow</Button> : null}
        {!deleted ? <Tooltip title="Altre azioni"><IconButton aria-label="Altre azioni" onClick={(e) => setEl(e.currentTarget)} sx={{ color: 'rgb(255 255 255 / .85)', '&:hover': { bgcolor: 'rgb(255 255 255 / .14)' } }}><CampoIcon name="more" /></IconButton></Tooltip> : null}
        <Menu anchorEl={el} open={Boolean(el)} onClose={() => setEl(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
          {item(<CampoIcon name="columns" size={16} />, 'Modifica…', onEdit, { disabled: !canChange || busy })}
          {menu.map((m) => item(m.icon ?? <CampoIcon name="plus" size={16} />, m.label, m.onClick, { disabled: m.disabled, danger: m.danger }))}
          {item(<CampoIcon name="copy" size={16} />, 'Copia il numero', () => { void copyToClipboard(c.number).then(() => toast.success('Numero copiato')) })}
          {item(<CampoIcon name="trash" size={16} />, 'Elimina', onDelete, { disabled: !canDelete || busy, danger: true })}
        </Menu>
      </>}>

      <Box sx={{ display: 'grid', gap: 2, alignItems: 'start' }}>
        <Box sx={{ display: 'grid', gap: 2, minWidth: 0 }}>
          <RecordSection icon="file" title="Descrizione">
            <Typography sx={{ fontSize: 13.5, lineHeight: 1.6, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: c.short_description ? 'text.primary' : 'text.secondary' }}>{c.short_description || 'Nessuna descrizione.'}</Typography>
          </RecordSection>
          {c.screenshot_url ? (
            <RecordSection icon="image" title="Screenshot" end={<Link href={c.screenshot_url} target="_blank" rel="noopener" underline="hover" sx={{ fontSize: 12.5, fontWeight: 550 }}>Apri a tutto schermo</Link>}>
              <Box component="a" href={c.screenshot_url} target="_blank" rel="noopener" aria-label="Apri lo screenshot a tutto schermo" sx={{ display: 'block', cursor: 'zoom-in' }}>
                <Box component="img" src={c.screenshot_url} alt={`Screenshot ${c.number}`} sx={{ display: 'block', width: '100%', maxHeight: 520, objectFit: 'contain', objectPosition: 'top left', borderRadius: '8px', border: '1px solid', borderColor: 'divider', bgcolor: 'archie.surface2' }} />
              </Box>
            </RecordSection>
          ) : null}
        </Box>

      </Box>
    </RecordModal>
  )
}
