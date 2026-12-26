import { type ReactNode } from 'react'
import { BrowserRouter } from 'react-router-dom'

import { AuthProvider } from '../../store/auth-context'
import { AppTheme } from '../../theme/useThemeMode'

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <AppTheme>
      <AuthProvider>
        <BrowserRouter>{children}</BrowserRouter>
      </AuthProvider>
    </AppTheme>
  )
}
