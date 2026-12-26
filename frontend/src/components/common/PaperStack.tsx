import { Box, type SxProps, type Theme } from '@mui/material'
import { forwardRef, type ReactNode } from 'react'

const edge = {
  content: '""',
  position: 'absolute',
  height: 90,
  border: '1px solid var(--c-line)',
  borderRadius: '18px',
  transition: 'opacity .3s',
} as const

/** A sheet with the edges of the next ones showing behind it. `behind` = how many are waiting (0, 1, 2 or more). */
export const PaperStack = forwardRef<HTMLDivElement, { behind?: number; children: ReactNode; sx?: SxProps<Theme> }>(
  function PaperStack({ behind = 2, children, sx }, ref) {
    return (
      <Box
        ref={ref}
        sx={[
          {
            position: 'relative',
            pt: '28px',
            '&::before': { ...edge, top: 0, left: 34, right: 34, bgcolor: 'color-mix(in srgb, var(--c-paper), var(--c-main) 20%)', opacity: behind > 1 ? 1 : 0 },
            '&::after': { ...edge, top: 14, left: 17, right: 17, bgcolor: 'color-mix(in srgb, var(--c-paper), var(--c-main) 10%)', opacity: behind > 0 ? 1 : 0 },
            '& > *': { position: 'relative', zIndex: 1 },
          },
          ...(Array.isArray(sx) ? sx : [sx]),
        ]}
      >
        {children}
      </Box>
    )
  },
)
