import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined'
import SearchRoundedIcon from '@mui/icons-material/SearchRounded'
import MenuOutlinedIcon from '@mui/icons-material/MenuOutlined'
import NotificationsNoneRoundedIcon from '@mui/icons-material/NotificationsNoneRounded'
import {
  AppBar,
  Avatar,
  Badge,
  Box,
  Button,
  ButtonBase,
  Drawer,
  IconButton,
  Menu,
  MenuItem,
  Snackbar,
  Stack,
  Toolbar,
  Tooltip,
  Typography,
  useMediaQuery,
} from '@mui/material'
import { useTheme } from '@mui/material/styles'

import { MoonIcon, SunIcon } from '../../theme/icons'
import { ease } from '../../theme/theme'
import { useThemeMode } from '../../theme/useThemeMode'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'

import { roleLabel } from '../../access/role-label'
import { AiAssistant } from '../../assistant/AiAssistant'
import { ChangePasswordDialog } from '../../auth/components/ChangePasswordDialog'
import { useAuth } from '../../store/auth-context'
import { CommandPalette, Kbd } from './CommandPalette'
import { MobileTabBar } from './MobileTabBar'
import { SidebarNav } from './SidebarNav'
import { useReminderCount } from './useReminderCount'
import { isNavActive, primaryRole, visibleNav } from './nav'

const EXPANDED = 236
const COLLAPSED = 68

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'A'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
}

function pageFromPath(pathname: string) {
  const part = pathname.split('/').filter(Boolean)[1] ?? ''
  return part.replace(/-/g, ' ').replace(/^\w/, (c) => c.toUpperCase())
}

export function AppLayout() {
  const { t } = useTranslation(['navigation', 'auth', 'access'])
  const theme = useTheme()
  const desktop = useMediaQuery(theme.breakpoints.up('md'))
  const { user, logout } = useAuth()
  const { mode, toggle } = useThemeMode()
  const navigate = useNavigate()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [accountAnchor, setAccountAnchor] = useState<null | HTMLElement>(null)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [passwordOpen, setPasswordOpen] = useState(false)
  const [passwordSaved, setPasswordSaved] = useState(false)

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const sidebarWidth = desktop && collapsed ? COLLAPSED : EXPANDED
  const leadRole = primaryRole(user?.roles ?? [])
  const { pathname } = useLocation()
  const navItems = visibleNav(user)
  const current = navItems.find((item) => isNavActive(pathname, item))
  const showReminders = navItems.some((item) => item.id === 'reminders')
  const dueCount = useReminderCount(showReminders)
  
  async function onLogout() {
    setAccountAnchor(null)
    await logout()
    navigate('/login', { replace: true })
  }

  const drawerPaper = {
    width: sidebarWidth,
    boxSizing: 'border-box' as const,
    color: 'var(--c-ink)',
    bgcolor: 'var(--c-bg)',
    border: 0,
    overflowX: 'hidden' as const,
  }

  return (
    <Box sx={{ display: 'flex', height: '100dvh', overflow: 'hidden', bgcolor: 'background.default' }}>
      <Button
        href="#main-content"
        sx={{
          position: 'absolute',
          left: 16,
          top: -48,
          zIndex: theme.zIndex.tooltip + 1,
          '&:focus': { top: 16 },
        }}
      >
        {t('navigation:skipToContent')}
      </Button>

      <Drawer
        variant="temporary"
        open={mobileOpen && !desktop}
        onClose={() => setMobileOpen(false)}
        ModalProps={{ keepMounted: true }}
        sx={{
          display: { xs: 'block', md: 'none' },
          '& .MuiDrawer-paper': { ...drawerPaper, width: EXPANDED },
        }}
      >
        <SidebarNav
          collapsed={false}
          showCollapse={false}
          onNavigate={() => setMobileOpen(false)}
          onLogout={() => void onLogout()}
        />
      </Drawer>

      <Drawer
        variant="permanent"
        open
        sx={{
          display: { xs: 'none', md: 'block' },
          width: sidebarWidth,
          flexShrink: 0,
          '& .MuiDrawer-paper': {
            ...drawerPaper,
            transition: theme.transitions.create('width', { duration: 180 }),
            '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
          },
        }}
      >
        <SidebarNav
          collapsed={collapsed}
          showCollapse
          onToggleCollapse={() => setCollapsed((value) => !value)}
          onLogout={() => void onLogout()}
        />
      </Drawer>

      <Stack sx={{ position: 'relative', flex: 1, minWidth: 0, height: '100dvh', overflow: 'clip', bgcolor: 'background.default', isolation: 'isolate' }}>
        <AppBar
          position="static"
          color="inherit"
          elevation={0}
          sx={{
            bgcolor: 'transparent',
            zIndex: 2,
          }}
        >
          <Toolbar sx={{ gap: 1.25, minHeight: { xs: 56, md: 60 }, px: { xs: 1, sm: 2.5 } }}>
            <IconButton
              edge="start"
              aria-label={mobileOpen ? t('navigation:closeMenu') : t('navigation:openMenu')}
              onClick={() => setMobileOpen((open) => !open)}
              sx={{ display: { md: 'none' } }}
            >
              {mobileOpen ? <CloseOutlinedIcon /> : <MenuOutlinedIcon />}
            </IconButton>
            <Stack direction="row" alignItems="center" spacing={1} sx={{ minWidth: 0, flex: 1 }}>
              <Typography noWrap sx={{ fontSize: '0.8125rem', color: 'text.secondary', display: { xs: 'none', sm: 'block' } }}>
                {t('auth:appName')}
              </Typography>
              <Typography aria-hidden sx={{ color: 'divider', display: { xs: 'none', sm: 'block' } }}>
                /
              </Typography>
              <Typography noWrap sx={{ fontSize: '0.8125rem', fontWeight: 500, color: 'text.primary' }}>
                {current ? t(`navigation:items.${current.id}`) : pageFromPath(pathname) || t('auth:appName')}
              </Typography>
            </Stack>
            <Tooltip title={mode === 'dark' ? 'Light theme' : 'Dark theme'}>
              <IconButton aria-label={mode === 'dark' ? 'Light theme' : 'Dark theme'} onClick={toggle} sx={{ width: 40, height: 40 }}>
                {mode === 'dark' ? <SunIcon sx={{ fontSize: 20 }} /> : <MoonIcon sx={{ fontSize: 20 }} />}
              </IconButton>
            </Tooltip>
            <ButtonBase
              onClick={() => setPaletteOpen(true)}
              aria-label={t('navigation:search')}
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                pl: 1.25,
                pr: { xs: 1.25, sm: 0.75 },
                height: 40,
                width: { xs: 36, sm: 240, lg: 340 },
                justifyContent: { xs: 'center', sm: 'flex-start' },
                borderRadius: '12px',
                border: '1px solid',
                borderColor: 'var(--c-line)',
                bgcolor: 'var(--c-field)',
                color: 'text.secondary',
                fontFamily: 'inherit',
                fontSize: 13,
                transition: 'border-color .15s, background-color .15s',
                '&:hover': { borderColor: 'color-mix(in srgb, var(--c-main) 45%, transparent)', bgcolor: 'var(--c-field)', boxShadow: '0 0 0 3px color-mix(in srgb, var(--c-main) 10%, transparent)' },
                '&:focus-visible': { outline: '2px solid var(--c-main)', outlineOffset: 2 },
              }}
            >
              <SearchRoundedIcon sx={{ fontSize: 18 }} />
              <Box component="span" sx={{ flex: 1, textAlign: 'left', display: { xs: 'none', sm: 'block' } }}>
                {t('navigation:search')}…
              </Box>
              <Box sx={{ display: { xs: 'none', sm: 'block' } }}>
                <Kbd>Ctrl K</Kbd>
              </Box>
            </ButtonBase>
            {showReminders ? (
              <Tooltip title={dueCount ? `${dueCount} late or due today` : 'Nothing due today'}>
                <IconButton
                  aria-label={dueCount ? `Reminders, ${dueCount} late or due today` : 'Reminders'}
                  onClick={() => navigate('/app/reminders')}
                  sx={{ width: 40, height: 40, border: '1px solid var(--c-line)', borderRadius: '12px', bgcolor: 'var(--c-field)' }}
                >
                  <Badge
                    badgeContent={dueCount}
                    max={99}
                    sx={{ '& .MuiBadge-badge': { bgcolor: 'var(--c-late)', color: 'var(--c-onmain)', fontSize: 10, height: 16, minWidth: 16, px: 0.5, } }}
                  >
                    <NotificationsNoneRoundedIcon sx={{ fontSize: 19 }} />
                  </Badge>
                </IconButton>
              </Tooltip>
            ) : null}
            <Button
              color="inherit"
              aria-haspopup="menu"
              aria-expanded={accountAnchor ? true : undefined}
              aria-controls={accountAnchor ? 'account-menu' : undefined}
              aria-label={t('navigation:accountMenu')}
              onClick={(event) => setAccountAnchor(event.currentTarget)}
              sx={{ color: 'text.primary', px: 1, minWidth: 0 }}
            >
              <Avatar sx={{ width: 32, height: 32, bgcolor: 'var(--c-main)', color: 'var(--c-onmain)', fontSize: '0.7rem', fontWeight: 650, }}>
                {initials(user?.full_name ?? '')}
              </Avatar>
              <Box sx={{ display: { xs: 'none', lg: 'block' }, textAlign: 'left', ml: 1.25, minWidth: 0 }}>
                <Typography noWrap variant="body2" sx={{ fontWeight: 500, maxWidth: 160, lineHeight: 1.3 }}>
                  {user?.full_name}
                </Typography>
                {leadRole ? (
                  <Box
                    component="span"
                    sx={{
                      display: 'block',
                      color: 'text.secondary',
                      fontSize: 11.5,
                      fontWeight: 500,
                      lineHeight: 1.3,
                      maxWidth: 160,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {roleLabel(leadRole, t)}
                  </Box>
                ) : null}
              </Box>
            </Button>
            <Menu
              id="account-menu"
              anchorEl={accountAnchor}
              open={Boolean(accountAnchor)}
              onClose={() => setAccountAnchor(null)}
              anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
              transformOrigin={{ vertical: 'top', horizontal: 'right' }}
            >
              <MenuItem disabled sx={{ opacity: '1 !important', flexDirection: 'column', alignItems: 'flex-start' }}>
                <Typography variant="body2" sx={{ fontWeight: 700 }}>
                  {user?.full_name}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {user?.email}
                </Typography>
              </MenuItem>
              <MenuItem
                onClick={() => {
                  setAccountAnchor(null)
                  setPasswordOpen(true)
                }}
              >
                {t('auth:changePassword')}
              </MenuItem>
              <MenuItem onClick={() => void onLogout()}>{t('auth:logout')}</MenuItem>
            </Menu>
          </Toolbar>
        </AppBar>
        <Box
          id="main-content"
          component="main"
          sx={{ flex: 1, overflow: 'auto', px: { xs: 1.5, sm: 2.5, lg: 3 }, pt: { xs: 2, md: 2.5 }, pb: { xs: 16, md: 13 } }}
        >
          <Box sx={{ maxWidth: 1480, mx: 'auto' }}>
            {/* Re-keyed per route so every page fades in. */}
            <Box key={pathname} sx={{ animation: `inkRise .3s ${ease} both` }}>
              <Outlet />
            </Box>
          </Box>
        </Box>
      </Stack>
      {desktop ? null : <MobileTabBar onMore={() => setMobileOpen(true)} />}
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <AiAssistant />
      {passwordOpen ? (
        <ChangePasswordDialog
          onClose={() => setPasswordOpen(false)}
          onChanged={() => {
            setPasswordOpen(false)
            setPasswordSaved(true)
          }}
        />
      ) : null}
      <Snackbar
        open={passwordSaved}
        autoHideDuration={5000}
        onClose={() => setPasswordSaved(false)}
        message={t('auth:passwordChanged')}
        anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
      />
    </Box>
  )
}
