import * as React from 'react'
import { Box, IconButton, LinearProgress, Typography } from '@mui/material'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'

/** Cornice della pagina: barra in alto, una colonna stretta, pulsanti in basso sempre a portata di pollice. */
export function Shell({ title, subtitle, progress, onBack, backLabel, footer, children }: {
  title: string
  subtitle?: string
  progress?: number
  onBack?: () => void
  backLabel?: string
  footer?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <Box sx={{ minHeight: '100dvh', bgcolor: 'background.default', color: 'text.primary', display: 'flex', flexDirection: 'column' }}>
      <Box component="header" sx={{ position: 'sticky', top: 0, zIndex: 2, bgcolor: 'background.paper', borderBottom: '1px solid', borderColor: 'divider' }}>
        <Box sx={{ maxWidth: 560, mx: 'auto', display: 'flex', alignItems: 'center', gap: 0.5, px: 0.5, minHeight: 56 }}>
          {onBack ? <IconButton aria-label={backLabel ?? 'Indietro'} onClick={onBack} sx={{ width: 48, height: 48 }}><ArrowBackIcon /></IconButton> : <Box sx={{ width: 12 }} />}
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography component="h1" sx={{ fontSize: 16, fontWeight: 650, lineHeight: 1.2 }}>{title}</Typography>
            {subtitle ? <Typography sx={{ fontSize: 12.5, color: 'text.secondary' }} noWrap>{subtitle}</Typography> : null}
          </Box>
        </Box>
        {progress != null ? <LinearProgress variant="determinate" value={progress * 100} aria-label="Avanzamento" sx={{ height: 3 }} /> : null}
      </Box>
      <Box component="main" sx={{ flex: 1, width: '100%', maxWidth: 560, mx: 'auto', px: 2, pt: 2.5, pb: 3 }}>{children}</Box>
      {footer ? (
        <Box sx={{ position: 'sticky', bottom: 0, zIndex: 2, bgcolor: 'background.paper', borderTop: '1px solid', borderColor: 'divider', pb: 'env(safe-area-inset-bottom)' }}>
          <Box sx={{ maxWidth: 560, mx: 'auto', display: 'flex', gap: 1, p: '10px 16px' }}>{footer}</Box>
        </Box>
      ) : null}
    </Box>
  )
}
