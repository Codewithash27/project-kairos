import { Box, Paper, Stack, ThemeProvider, Typography } from '@mui/material'
import { useTranslation } from 'react-i18next'
import { Outlet } from 'react-router-dom'

import { BrandMark } from '../../components/common/BrandMark'
import { APP_VERSION_LABEL } from '../../config/version'
import { serif, themes } from '../../theme/theme'
import { cssVars } from '../../theme/tokens'
import { Office } from './Office'

/**
 * Sign in, register and password pages: an office in the evening, with the form as a card in front of the window.
 * The card always uses the dark colours, because the room behind it is dark in both themes.
 */
export function AuthLayout() {
  const { t } = useTranslation('auth')

  return (
    <Box sx={{ position: 'relative', minHeight: '100dvh', display: 'flex', flexDirection: { xs: 'column', md: 'row' } }}>
      <Box sx={{ position: { xs: 'absolute', md: 'fixed' }, inset: 0, height: { xs: 330, md: 'auto' } }}>
        <Office />
      </Box>

      <Box
        component="section"
        sx={{
          position: { xs: 'relative', md: 'fixed' },
          left: 0,
          top: 0,
          height: { xs: 290, md: 'auto' },
          flexShrink: 0,
          px: { xs: 2.5, sm: 4, md: 5, xl: 7 },
          pt: { xs: 2.5, md: 4 },
          color: '#fff',
          pointerEvents: 'none',
        }}
      >
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', fontFamily: serif, fontWeight: 600, fontSize: { xs: 26, md: 32 }, lineHeight: 1, letterSpacing: '-0.01em' }}>
          <ThemeProvider theme={themes.dark}>
            <BrandMark size={44} />
          </ThemeProvider>
          <span>{t('appName')}</span>
        </Stack>
        <Typography
          component="h1"
          sx={{
            mt: { xs: 2, md: 'clamp(14px, 3.4vh, 44px)' },
            fontFamily: serif,
            fontWeight: 600,
            letterSpacing: '-0.025em',
            lineHeight: 1.06,
            fontSize: { xs: 30, sm: 40, md: 'clamp(34px, min(3.7vw, 7vh), 74px)' },
            textShadow: '0 2px 24px rgba(20,12,50,0.45)',
          }}
        >
          {t('heroTitleLine1')} <br />
          {t('heroTitleLine2')}
        </Typography>
      </Box>

      <Box
        sx={{
          position: 'relative',
          ml: { md: 'auto' },
          width: { xs: '100%', md: 'clamp(400px, 31vw, 500px)' },
          flexGrow: { xs: 1, md: 0 },
          minHeight: { md: '100dvh' },
          mr: { md: 'clamp(24px, 5vw, 110px)' },
          py: { md: 4 },
          display: 'flex',
          alignItems: { xs: 'stretch', md: 'center' },
        }}
      >
        <ThemeProvider theme={themes.dark}>
          <Box
            sx={{
              ...cssVars('dark'),
              colorScheme: 'dark',
              width: '100%',
              bgcolor: 'var(--c-paper)',
              color: 'var(--c-ink)',
              borderRadius: { xs: '24px 24px 0 0', md: '22px' },
              px: { xs: 2.5, sm: 4, md: 4.5 },
              py: { xs: 4, md: 4.5 },
              boxShadow: { md: '0 2px 6px rgba(14,8,34,0.3), 0 30px 70px -12px rgba(14,8,34,0.6)' },
            }}
          >
            <Stack spacing={3} sx={{ width: '100%', maxWidth: 440, mx: 'auto' }}>
              <Paper
                data-testid="auth-card"
                sx={{
                  width: '100%',
                  bgcolor: 'transparent',
                  '& h1': { fontSize: { xs: 30, md: 36 }, letterSpacing: '-0.02em' },
                  '& .MuiOutlinedInput-root': { minHeight: 52, fontSize: 16 },
                  '& .MuiInputLabel-root:not(.MuiInputLabel-shrink)': { transform: 'translate(14px, 14px) scale(1)' },
                  '& .MuiButton-contained': { minHeight: 52, fontSize: 16 },
                }}
              >
                <Outlet />
              </Paper>
              <Typography component="p" sx={{ fontSize: 13, color: 'text.secondary' }}>
                {t('releaseVersion', { version: APP_VERSION_LABEL })}
              </Typography>
            </Stack>
          </Box>
        </ThemeProvider>
      </Box>
    </Box>
  )
}
