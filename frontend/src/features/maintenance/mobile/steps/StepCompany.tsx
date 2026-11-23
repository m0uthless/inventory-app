import { Box, ButtonBase, Typography } from '@mui/material'

import { COMPANY_LABEL, type Company } from '../reportDraft'
import { StepTitle } from './parts'

const LOGO: Record<Company, string> = { biotron: '/report-logos/biotron.png', medical_imaging: '/report-logos/medical_imaging.png' }

/** Passo 2 · Intestazione: Biotron o Medical Imaging; un tocco sceglie e va avanti. */
export default function StepCompany({ value, onPick }: { value: Company | null; onPick: (c: Company) => void }) {
  return (
    <Box>
      <StepTitle hint="L'intestazione del rapportino. Puoi cambiarla ogni volta.">Intestazione</StepTitle>
      <Box sx={{ display: 'grid', gap: 1.5 }}>
        {(Object.keys(COMPANY_LABEL) as Company[]).map((c) => {
          const on = value === c
          return (
            <ButtonBase key={c} onClick={() => onPick(c)} aria-pressed={on} sx={{
              display: 'grid', justifyItems: 'center', gap: 1.25, p: '20px 16px', minHeight: 128, borderRadius: '12px',
              border: '1px solid', borderColor: on ? 'primary.main' : 'divider', bgcolor: 'background.paper',
              boxShadow: (t) => (on ? `inset 0 0 0 1px ${t.palette.primary.main}` : 'none'),
              '&.Mui-focusVisible': { boxShadow: (t) => t.palette.archie.focusRing },
            }}>
              {/* Logo su fondo bianco anche in tema scuro: i PNG sono pensati per la carta. */}
              <Box sx={{ bgcolor: '#fff', borderRadius: '8px', px: 1.5, py: 1, display: 'grid', placeItems: 'center', height: 64 }}>
                <Box component="img" src={LOGO[c]} alt="" sx={{ maxHeight: 48, maxWidth: 220, objectFit: 'contain' }} />
              </Box>
              <Typography sx={{ fontSize: 16, fontWeight: 650 }}>{COMPANY_LABEL[c]}</Typography>
              {on ? <Typography sx={{ fontSize: 12, color: 'primary.main', mt: -0.75 }}>Ultima usata</Typography> : null}
            </ButtonBase>
          )
        })}
      </Box>
    </Box>
  )
}
