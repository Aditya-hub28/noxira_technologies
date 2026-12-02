// Free hosts put the backend to sleep when idle. On page load we send one
// silent request to the health URL so it wakes while the visitor reads the page.
// Set VITE_BACKEND_URL (e.g. https://your-service.onrender.com) at build time.
// If it is not set, nothing happens.
export function wakeBackend() {
  const base = (import.meta.env.VITE_BACKEND_URL || '').trim().replace(/\/+$/, '')
  if (!base) return
  try {
    fetch(`${base}/api/health`, {
      method: 'GET',
      mode: 'no-cors',
      cache: 'no-store',
      credentials: 'omit',
      keepalive: true,
    }).catch(() => {})
  } catch {
    /* ignore: this is only a wake-up call */
  }
}
