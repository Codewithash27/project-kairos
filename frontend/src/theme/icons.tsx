import { createSvgIcon } from '@mui/material'

/** Thin line icons, one set for the menu and the lead card. */
const line = (name: string, d: string) =>
  createSvgIcon(<path d={d} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />, name)

export const CallIcon = line('Call', 'M6 4h3l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v3a2 2 0 0 1-2 2A14 14 0 0 1 4 6a2 2 0 0 1 2-2z')
export const NoAnswerIcon = line('NoAnswer', 'M6 6l12 12M18 6 6 18')
export const LaterIcon = line('Later', 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z')
export const WonIcon = line('Won', 'M5 12.5l5 5L20 7')
export const ChatIcon = line('Chat', 'M4 5h16v11H10l-4 4v-4H4zM8 9h8M8 12h5')
export const PeopleIcon = line('People', 'M12.500 8a3.500 3.500 0 1 1-7 0 3.500 3.500 0 0 1 7 0zM3 20c0-3.500 2.500-6 6-6s6 2.500 6 6M16 5a3.500 3.500 0 0 1 0 6.500M18 14.500c2 .8 3 2.800 3 5.500')
export const TeamIcon = line('Team', 'M15.500 8.500a3.500 3.500 0 1 1-7 0 3.500 3.500 0 0 1 7 0zM5.500 20c0-3.500 2.700-5.500 6.500-5.500s6.500 2 6.500 5.500')
export const BoardIcon = line('Board', 'M4 4h4v16H4zM10 4h4v11h-4zM16 4h4v7h-4z')
export const FolderIcon = line('Folder', 'M4 7h6l2 2h8v10H4z')
export const HomeIcon = line('Home', 'M4 11l8-7 8 7v9h-5.500v-6h-5v6H4z')
export const GaugeIcon = line('Gauge', 'M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z')
export const ReportIcon = line('Report', 'M4 20h16M7 16v-5M12 16V6M17 16v-8')
export const BuildingIcon = line('Building', 'M5 20V4h9v16M14 9h5v11M3 20h18M8 8h3M8 12h3M8 16h3')
export const KeyIcon = line('Key', 'M11 9.500a3.500 3.500 0 1 1-7 0 3.500 3.500 0 0 1 7 0zM11 9.500h9v4M16 9.500V13')
export const ListIcon = line('List', 'M4 7l1.500 1.500L8 6M4 16l1.500 1.500L8 15M12 7h8M12 16h8')
export const SunIcon = line('Sun', 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600 7 7M17 17l1.400 1.400M5.600 18.400 7 17M17 7l1.400-1.400')
export const MoonIcon = line('Moon', 'M19 14.500A7.500 7.500 0 0 1 9.500 5a7.500 7.500 0 1 0 9.500 9.500z')
