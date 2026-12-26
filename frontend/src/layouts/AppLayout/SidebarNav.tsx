import AddRoundedIcon from '@mui/icons-material/AddRounded'
import type { SvgIconComponent } from '@mui/icons-material'
import {
  Avatar,
  Box,
  ButtonBase,
  IconButton,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material'
import MenuOpenOutlinedIcon from '@mui/icons-material/MenuOpenOutlined'
import LogoutRoundedIcon from '@mui/icons-material/LogoutRounded'
import MenuOutlinedIcon from '@mui/icons-material/MenuOutlined'
import { useTranslation } from 'react-i18next'
import { Link as RouterLink, useLocation } from 'react-router-dom'

import { BrandMark } from '../../components/common/BrandMark'
import { roleLabel } from '../../access/role-label'
import { useAuth } from '../../store/auth-context'
import { serif } from '../../theme/theme'
import { useReminderCount } from './useReminderCount'
import { SECTIONS, homePath, isNavActive, primaryRole, visibleNav, type NavItem } from './nav'

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'A'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
}

function NavButton({
  item,
  label,
  collapsed,
  active,
  badge,
  onNavigate,
}: {
  item: NavItem
  label: string
  collapsed: boolean
  active: boolean
  badge?: number
  onNavigate?: () => void
}) {
  const Icon = item.icon
  const tip = badge && badge > 0 ? `${label} (${badge})` : label
  const button = (
    <ListItemButton
      component={RouterLink}
      to={item.path}
      selected={active}
      aria-current={active ? 'page' : undefined}
      aria-label={tip}
      onClick={onNavigate}
      sx={{
        position: 'relative',
        minHeight: 44,
        borderRadius: '12px',
        mb: '4px',
        px: 1.5,
        justifyContent: collapsed ? 'center' : 'flex-start',
        color: active ? 'var(--c-navink)' : 'var(--c-soft)',
        transition: 'background-color .2s, color .2s, box-shadow .2s',
        '&.Mui-selected, &.Mui-selected:hover': { bgcolor: 'var(--c-navon)', color: 'var(--c-navink)' },
        '&:hover': { bgcolor: 'var(--c-raise)', color: 'var(--c-ink)' },
        '&:focus-visible': { outline: '2px solid var(--c-main)', outlineOffset: '-2px' },
      }}
    >
      <ListItemIcon
        sx={{
          minWidth: collapsed ? 0 : 34,
          color: 'inherit',
          justifyContent: 'center',
          position: 'relative',
        }}
      >
        <Icon sx={{ fontSize: 20 }} aria-hidden />
        {collapsed && badge && badge > 0 ? (
          <Box
            sx={{
              position: 'absolute',
              top: -2,
              right: -2,
              minWidth: 16,
              height: 16,
              px: 0.4,
              borderRadius: 999,
              bgcolor: 'var(--c-main)',
              color: 'var(--c-onmain)',
              fontSize: 10,
              fontWeight: 700,
              display: 'grid',
              placeItems: 'center',
              lineHeight: 1,
            }}
          >
            {badge > 99 ? '99+' : badge}
          </Box>
        ) : null}
      </ListItemIcon>
      {collapsed ? null : (
        <ListItemText
          primary={
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
              <Box component="span" sx={{ fontWeight: active ? 600 : 500, fontSize: '0.9375rem' }}>
                {label}
              </Box>
              {badge && badge > 0 ? (
                <Box
                  component="span"
                  sx={{
                    minWidth: 20,
                    height: 18,
                    px: 0.6,
                    borderRadius: '5px',
                    bgcolor: 'var(--c-main)',
                    color: 'var(--c-onmain)',
                    fontSize: 11,
                    fontWeight: 600,
                    fontVariantNumeric: 'tabular-nums',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {badge > 99 ? '99+' : badge}
                </Box>
              ) : null}
            </Stack>
          }
        />
      )}
    </ListItemButton>
  )

  if (!collapsed) return button
  return (
    <Tooltip title={tip} placement="right">
      {button}
    </Tooltip>
  )
}

/** A quiet row in the sidebar for an action (New lead, Ask CRM). */
function QuickRow({
  collapsed,
  icon: Icon,
  label,
  hint,
  to,
  onClick,
}: {
  collapsed: boolean
  icon: SvgIconComponent
  label: string
  hint?: string
  to?: string
  onClick?: () => void
}) {
  const linkProps = to ? { component: RouterLink, to } : {}
  const row = (
    <ButtonBase
      {...linkProps}
      onClick={onClick}
      aria-label={label}
      sx={{
        width: '100%',
        height: 42,
        px: 1.5,
        gap: 1.5,
        borderRadius: '12px',
        justifyContent: collapsed ? 'center' : 'flex-start',
        color: 'var(--c-soft)',
        fontFamily: 'inherit',
        fontSize: '0.9375rem',
        fontWeight: 500,
        border: '1px solid var(--c-line)',
        transition: 'background-color .12s, border-color .12s',
        '&:hover': { bgcolor: 'var(--c-raise)', borderColor: 'var(--c-line)', color: 'var(--c-ink)' },
        '&:focus-visible': { outline: '2px solid var(--c-main)', outlineOffset: 2 },
      }}
    >
      <Icon sx={{ fontSize: 17, color: 'var(--c-soft)' }} />
      {collapsed ? null : (
        <>
          <Box component="span" sx={{ flex: 1, textAlign: 'left' }}>
            {label}
          </Box>
          {hint ? (
            <Box component="span" sx={{ fontSize: 10.5, color: 'var(--c-faint)' }}>
              {hint}
            </Box>
          ) : null}
        </>
      )}
    </ButtonBase>
  )
  return collapsed ? (
    <Tooltip title={label} placement="right">
      {row}
    </Tooltip>
  ) : (
    row
  )
}

export function SidebarNav({
  collapsed,
  showCollapse,
  onToggleCollapse,
  onNavigate,
  onLogout,
}: {
  collapsed: boolean
  showCollapse: boolean
  onToggleCollapse?: () => void
  onNavigate?: () => void
  onLogout?: () => void
}) {
  const { t } = useTranslation(['navigation', 'access', 'auth'])
  const { user } = useAuth()
  const { pathname } = useLocation()
  const roles = user?.roles ?? []
  const items = visibleNav(user)
  const roleNames = user?.roles.map((role) => roleLabel(role, t)).join(', ')
  const leadRole = primaryRole(roles)
  const homeLink = homePath(user)
  const showReminders = items.some((item) => item.id === 'reminders')
  const reminderCount = useReminderCount(showReminders)
  const canCreateLead = Boolean(user?.permissions.includes('leads.create')) && items.some((item) => item.id === 'leads')


  return (
    <Stack sx={{ height: '100%' }}>
      <Stack
        direction="row"
        alignItems="center"
        spacing={1.25}
        sx={{ px: collapsed ? 1 : 1.75, minHeight: 64, justifyContent: collapsed ? 'center' : 'flex-start' }}
      >
        {collapsed ? null : (
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography
              component={RouterLink}
              to={homeLink}
              onClick={onNavigate}
              sx={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 1.25,
                color: 'var(--c-ink)',
                textDecoration: 'none',
                fontFamily: serif,
                fontWeight: 600,
                fontSize: '1.375rem',
                letterSpacing: '-0.01em',
                lineHeight: 1.2,
              }}
            >
              <BrandMark />
              {t('navigation:brand')}
            </Typography>
          </Box>
        )}
        {showCollapse ? (
          <Tooltip title={collapsed ? t('navigation:expandSidebar') : t('navigation:collapseSidebar')} placement="right">
            <IconButton
              size="small"
              aria-label={collapsed ? t('navigation:expandSidebar') : t('navigation:collapseSidebar')}
              onClick={onToggleCollapse}
              sx={{ color: 'var(--c-faint)', '&:hover': { color: 'var(--c-ink)', bgcolor: 'var(--c-raise)' } }}
            >
              {collapsed ? <MenuOutlinedIcon fontSize="small" /> : <MenuOpenOutlinedIcon fontSize="small" />}
            </IconButton>
          </Tooltip>
        ) : null}
      </Stack>

      {canCreateLead ? (
        <Box sx={{ px: 1, pb: 1 }}>
          <QuickRow
            collapsed={collapsed}
            icon={AddRoundedIcon}
            label="New lead"
            to="/app/leads?new=1"
            onClick={onNavigate}
          />
        </Box>
      ) : null}

      <Box component="nav" aria-label={t('navigation:mainNavigation')} sx={{ flex: 1, overflowY: 'auto', px: 1, pb: 2, '&::-webkit-scrollbar-thumb': { backgroundColor: 'var(--c-track)' } }}>
        {SECTIONS.map((section) => {
          const sectionItems = items.filter((item) => item.section === section)
          if (sectionItems.length === 0) return null
          const showHeading = items.some((item) => item.section !== section)
          return (
            <Box key={section} sx={{ mb: 1 }}>
              {collapsed || !showHeading ? null : (
                <Typography
                  variant="caption"
                  sx={{
                    display: 'block',
                    px: 1,
                    pt: 1.25,
                    pb: 0.5,
                    color: 'var(--c-faint)',
                    fontSize: 13,
                    fontWeight: 500,
                  }}
                >
                  {t(`navigation:sections.${section}`)}
                </Typography>
              )}
              <List disablePadding>
                {sectionItems.map((item) => (
                  <NavButton
                    key={item.id}
                    item={item}
                    label={t(`navigation:items.${item.id}`)}
                    collapsed={collapsed}
                    active={isNavActive(pathname, item)}
                    badge={item.id === 'reminders' ? reminderCount : undefined}
                    onNavigate={onNavigate}
                  />
                ))}
              </List>
            </Box>
          )
        })}
      </Box>


      <Box sx={{ p: 1, borderTop: '1px solid var(--c-line)' }}>
        <Stack
          direction="row"
          spacing={1}
          alignItems="center"
          sx={{ p: 0.75, borderRadius: '6px', justifyContent: collapsed ? 'center' : 'flex-start' }}
        >
          <Avatar
            sx={{
              width: 34,
              height: 34,
              borderRadius: '11px',
              bgcolor: 'var(--c-main)',
              color: 'var(--c-onmain)',
              fontSize: '0.6875rem',
              fontWeight: 600,
            }}
          >
            {initials(user?.full_name ?? '')}
          </Avatar>
          {collapsed ? null : (
            <>
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography noWrap sx={{ fontWeight: 600, fontSize: '0.875rem', color: 'var(--c-ink)', lineHeight: 1.3 }}>
                  {user?.full_name}
                </Typography>
                <Typography noWrap sx={{ fontSize: 13, color: 'var(--c-faint)', lineHeight: 1.3 }}>
                  {leadRole ? roleLabel(leadRole, t) : roleNames}
                </Typography>
              </Box>
              {onLogout ? (
                <Tooltip title={t('auth:logout')} placement="top">
                  <IconButton
                    size="small"
                    aria-label={t('auth:logout')}
                    onClick={onLogout}
                    sx={{ color: 'var(--c-faint)', '&:hover': { color: 'var(--c-ink)', bgcolor: 'var(--c-raise)' } }}
                  >
                    <LogoutRoundedIcon sx={{ fontSize: 18 }} />
                  </IconButton>
                </Tooltip>
              ) : null}
            </>
          )}
        </Stack>
      </Box>
    </Stack>
  )
}
