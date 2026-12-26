const refreshListeners = new Set<() => void>()

/** Ask the bell and the sidebar to reload the reminder count after a save. */
export function refreshReminderBadge() {
  refreshListeners.forEach((listener) => listener())
}

export function subscribeReminderRefresh(listener: () => void) {
  refreshListeners.add(listener)
  return () => {
    refreshListeners.delete(listener)
  }
}
