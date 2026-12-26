import ArrowForwardOutlinedIcon from '@mui/icons-material/ArrowForwardOutlined'
import { Box, Stack, Typography } from '@mui/material'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { HeroBanner } from '../../components/common/ui'
import { roleLabel } from '../role-label'
import { useAuth } from '../../store/auth-context'
import { visibleNav } from '../../layouts/AppLayout/nav'

export function HomePage() {
  const { t } = useTranslation(['navigation', 'access'])
  const { user } = useAuth()
  const roles = user?.roles ?? []
  const items = visibleNav(user).filter((item) => item.id !== 'home')

  return (
    <Stack spacing={{ xs: 2.5, sm: 3 }}>
      <HeroBanner
        name={user?.full_name}
        summary={t(`navigation:roleIntro.${roles[0] ?? 'default'}`, { defaultValue: t('navigation:roleIntro.default') })}
        actions={roles.map((role) => (
          <Box
            key={role}
            sx={{ px: 1.25, py: 0.5, borderRadius: '7px', bgcolor: 'var(--c-raise)', border: '1px solid var(--c-line)', color: 'var(--c-ink)', fontSize: 12, fontWeight: 600 }}
          >
            {roleLabel(role, t)}
          </Box>
        ))}
      />

      <Stack spacing={1.25}>
        <Typography variant="h2" sx={{ fontSize: '1.05rem' }}>
          {t('navigation:quickAccess')}
        </Typography>

        <Box
          className="ink-stagger"
          sx={{
            display: 'grid',
            gap: 1.5,
            gridTemplateColumns: {
              xs: '1fr',
              sm: 'repeat(2, minmax(0, 1fr))',
              lg: 'repeat(3, minmax(0, 1fr))',
            },
          }}
        >
          {items.map((item) => {
            const Icon = item.icon
            const ready = Boolean(item.ready)
            return (
              <Box
                key={item.id}
                component={Link}
                to={item.path}
                sx={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 1.25,
                  minHeight: { xs: 132, sm: 148 },
                  p: 2,
                  borderRadius: '18px',
                  border: '1px solid',
                  borderColor: 'divider',
                  bgcolor: 'var(--c-paper)',
                  textDecoration: 'none',
                  color: 'inherit',
                  boxShadow: '0 1px 2px color-mix(in srgb, #2a1730 16%, transparent)',
                  opacity: ready ? 1 : 0.78,
                  transition: 'transform .18s, box-shadow .18s, border-color .18s',
                  '&:hover': {
                    transform: 'translateY(-2px)',
                    borderColor: 'color-mix(in srgb, var(--c-main) 35%, transparent)',
                    boxShadow: '0 12px 28px -12px color-mix(in srgb, var(--c-main) 25%, transparent)',
                    '& .home-go': { color: 'var(--c-main)', transform: 'translateX(2px)' },
                  },
                  '&:focus-visible': {
                    outline: '2px solid var(--c-main)',
                    outlineOffset: 2,
                  },
                  '@media (prefers-reduced-motion: reduce)': {
                    transition: 'none',
                    '&:hover': { transform: 'none' },
                  },
                }}
              >
                <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center' }}>
                  <Box
                    sx={{
                      width: 40,
                      height: 40,
                      borderRadius: '12px',
                      flexShrink: 0,
                      display: 'grid',
                      placeItems: 'center',
                      bgcolor: ready ? 'color-mix(in srgb, var(--c-main) 14%, transparent)' : 'var(--c-raise)',
                      color: ready ? 'var(--c-main)' : 'text.secondary',
                    }}
                  >
                    <Icon fontSize="small" aria-hidden />
                  </Box>
                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography sx={{ fontWeight: 700, lineHeight: 1.3 }}>
                      {t(`navigation:items.${item.id}`)}
                    </Typography>
                    {!ready ? (
                      <Typography variant="caption" color="text.secondary" fontWeight={600}>
                        {t('navigation:comingSoon')}
                      </Typography>
                    ) : null}
                  </Box>
                  <ArrowForwardOutlinedIcon className="home-go" sx={{ fontSize: 18, color: 'text.secondary', transition: 'all .15s' }} aria-hidden />
                </Stack>
                <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.5, flex: 1 }}>
                  {t(`navigation:hints.${item.id}`, { defaultValue: '' })}
                </Typography>
              </Box>
            )
          })}
        </Box>
      </Stack>
    </Stack>
  )
}
