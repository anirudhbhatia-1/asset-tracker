import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { initMonitoring } from './utils/monitoring'
import { reloadOnceForNewBuild } from './utils/chunkReload'

// Error reporting, only when VITE_SENTRY_DSN is set at build time.
initMonitoring()

// A lazy page file from the previous deploy is gone: reload once for the new
// build instead of failing (guarded against loops in utils/chunkReload).
window.addEventListener('vite:preloadError', (event) => {
  if (reloadOnceForNewBuild()) event.preventDefault()
})

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
