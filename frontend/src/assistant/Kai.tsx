import { Box } from '@mui/material'
import { keyframes } from '@mui/material/styles'

const blink = keyframes`
  0%, 95.9%, 100% { opacity: 0; }
  96%, 99.4% { opacity: 1; }
`

const picture = { position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block', objectFit: 'cover' } as const

/** Two pictures of the same pose; the second one, with the eyes shut, shows for a moment as a blink. */
function Blinking({ open, shut, position = 'center' }: { open: string; shut: string; position?: string }) {
  return (
    <>
      <Box component="img" src={open} alt="" draggable={false} sx={{ ...picture, objectPosition: position }} />
      <Box
        component="img"
        src={shut}
        alt=""
        draggable={false}
        sx={{ ...picture, objectPosition: position, opacity: 0, animation: `${blink} 5s infinite` }}
      />
    </>
  )
}

/** Kai, the CRM assistant, rendered in 3D: head and shoulders with nothing behind. */
export function KaiFigure({ height }: { height: number }) {
  return (
    <Box aria-hidden sx={{ position: 'relative', width: height * 0.75, height, flexShrink: 0 }}>
      <Blinking open="/assistant/kai.webp" shut="/assistant/kai-blink.webp" />
    </Box>
  )
}

/** Kai at his desk; fills its parent. The left half of the picture is kept quiet for text. */
export function KaiDesk() {
  return (
    <Box aria-hidden sx={{ position: 'absolute', inset: 0 }}>
      <Blinking open="/assistant/kai-desk.webp" shut="/assistant/kai-desk-blink.webp" position="right center" />
      <Box sx={{ position: 'absolute', inset: 0, background: 'linear-gradient(90deg, rgba(28,14,34,.82) 25%, rgba(28,14,34,0) 58%)' }} />
    </Box>
  )
}
