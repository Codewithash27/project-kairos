import { CssBaseline, ThemeProvider } from '@mui/material'
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'

import { themes } from './theme'
import type { ThemeMode } from './tokens'

const KEY = 'crm.theme'

function savedMode(): ThemeMode {
  try {
    return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

const ModeContext = createContext<{ mode: ThemeMode; toggle: () => void }>({ mode: 'light', toggle: () => undefined })

/** Gives the whole app its theme and remembers light or dark on this device. */
export function AppTheme({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<ThemeMode>(savedMode)
  const value = useMemo(
    () => ({
      mode,
      toggle: () => {
        const next: ThemeMode = mode === 'dark' ? 'light' : 'dark'
        try {
          localStorage.setItem(KEY, next)
        } catch {
          // Private windows may block storage; the theme still changes for now.
        }
        setMode(next)
      },
    }),
    [mode],
  )
  return (
    <ModeContext.Provider value={value}>
      <ThemeProvider theme={themes[mode]}>
        <CssBaseline />
        {children}
      </ThemeProvider>
    </ModeContext.Provider>
  )
}

export const useThemeMode = () => useContext(ModeContext)
