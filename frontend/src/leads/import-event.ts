/** Leads were imported outside the Leads page (Kai's chat). An open Leads page then shows them. */
const LEADS_IMPORTED = 'crm-leads:imported'

export function announceImport(projectId: string) {
  window.dispatchEvent(new CustomEvent<string>(LEADS_IMPORTED, { detail: projectId }))
}

export function onImportAnnounced(listener: (projectId: string) => void) {
  const handle = (event: Event) => listener((event as CustomEvent<string>).detail)
  window.addEventListener(LEADS_IMPORTED, handle)
  return () => window.removeEventListener(LEADS_IMPORTED, handle)
}
