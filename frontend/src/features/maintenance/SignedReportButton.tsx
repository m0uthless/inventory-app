import { useState } from 'react'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, useMediaQuery } from '@mui/material'
import type { ButtonProps } from '@mui/material'
import { useTheme } from '@mui/material/styles'
import PhoneLinkDialog from './PhoneLinkDialog'

/**
 * «Compila e firma»: il rapportino da firmare sul telefono.
 * Su uno schermo piccolo (il telefono) porta direttamente alla pagina; sul PC mostra il QR
 * e il link da aprire con il telefono.
 */
export default function SignedReportButton({ path, label = 'Compila e firma', icon, ...button }: {
  path: string
  label?: string
  icon?: ReactNode
} & Omit<ButtonProps, 'onClick' | 'children'>) {
  const theme = useTheme()
  const phone = useMediaQuery(theme.breakpoints.down('md'))
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button {...button} startIcon={icon} onClick={() => (phone ? navigate(path) : setOpen(true))}>{label}</Button>
      {phone ? null : <PhoneLinkDialog open={open} onClose={() => setOpen(false)} path={path} />}
    </>
  )
}
