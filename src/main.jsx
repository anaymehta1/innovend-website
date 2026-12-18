import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './index.css'
import App from './App.jsx'
import { AuthProvider } from './contexts/AuthContext'
import ErrorBoundary from './components/ErrorBoundary'

// After a site update, a page left open asks for files that no longer exist. Refresh it once to
// pick up the new version (at most once a minute, and never while offline).
window.addEventListener('vite:preloadError', () => {
  try {
    const last = Number(sessionStorage.getItem('reloadedForUpdate') || 0)
    if (!navigator.onLine || Date.now() - last < 60000) return
    sessionStorage.setItem('reloadedForUpdate', String(Date.now()))
    window.location.reload()
  } catch { /* storage blocked: the error message offers a refresh button instead */ }
})

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <AuthProvider>
          <App />
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>,
)
