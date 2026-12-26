import { Box, Stack, Typography } from '@mui/material'
import type { ReactNode } from 'react'

export function KaiBubble({ children }: { children: ReactNode }) {
  return (
    <Box
      sx={{
        fontSize: 14,
        lineHeight: 1.6,
        color: 'var(--c-ink)',
        bgcolor: 'var(--c-raise)',
        borderRadius: '4px 14px 14px 14px',
        px: 1.75,
        py: 1.5,
        wordBreak: 'break-word',
      }}
    >
      {children}
    </Box>
  )
}

export function UserBubble({ children, time }: { children: ReactNode; time?: string }) {
  return (
    <Stack alignItems="flex-end">
      <Box
        sx={{
          maxWidth: '85%',
          bgcolor: 'var(--c-track)',
          color: 'var(--c-ink)',
          px: 1.5,
          py: 1,
          borderRadius: '12px 12px 4px 12px',
          fontSize: 14,
          lineHeight: 1.5,
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
        }}
      >
        {children}
      </Box>
      {time ? <Typography sx={{ fontSize: 11, color: 'var(--c-soft)', mt: 0.5 }}>{time}</Typography> : null}
    </Stack>
  )
}
