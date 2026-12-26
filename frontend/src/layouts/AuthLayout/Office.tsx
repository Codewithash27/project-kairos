import { Box } from '@mui/material'
import { useEffect, useRef } from 'react'

const layer = { position: 'absolute', width: '100%', height: '100%', objectFit: 'cover', objectPosition: { xs: '24% 100%', md: '0% 84%' }, transition: 'transform .9s cubic-bezier(0.2, 0.7, 0.2, 1)' } as const

/**
 * The office behind the sign-in form, rendered in 3D: `office-city.webp` is the evening outside, `office-room.webp` the desk
 * with a clear window. The two move by different amounts with the pointer, so the window has real depth.
 */
export function Office() {
  const scene = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const look = (event: PointerEvent) => {
      scene.current?.style.setProperty('--x', String((event.clientX / window.innerWidth) * 2 - 1))
      scene.current?.style.setProperty('--y', String((event.clientY / window.innerHeight) * 2 - 1))
    }
    window.addEventListener('pointermove', look, { passive: true })
    return () => window.removeEventListener('pointermove', look)
  }, [])

  return (
    <Box ref={scene} aria-hidden sx={{ position: 'absolute', inset: 0, overflow: 'hidden', bgcolor: '#2b2756' }}>
      <Box
        component="img"
        src="/sign-in/office-city.webp"
        alt=""
        sx={{ ...layer, transform: 'translate(calc(var(--x, 0) * 14px), calc(var(--y, 0) * 6px)) scale(1.05)' }}
      />
      <Box
        component="img"
        src="/sign-in/office-room.webp?v=kairos"
        alt=""
        sx={{ ...layer, transform: 'translate(calc(var(--x, 0) * -9px), calc(var(--y, 0) * -4px)) scale(1.03)' }}
      />
      {/* The evening is a little darker behind the headline, so white text stays easy to read. */}
      <Box sx={{ position: 'absolute', inset: 0, background: { xs: 'linear-gradient(rgba(36,20,56,0.62), rgba(36,20,56,0.4) 45%, transparent 75%)', md: 'radial-gradient(56% 40% at 10% 12%, rgba(36,20,56,0.72) 0%, rgba(36,20,56,0.5) 48%, transparent 100%)' } }} />
    </Box>
  )
}
