import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './ui/theme.css'
import './index.css'
import App from './App.tsx'
import { ErrorBoundary } from './app/ErrorBoundary'
import { registerSW } from 'virtual:pwa-register'
import { useAppStore } from './state/store'
import { loadProductRuns } from './data/useProductRuns'

// Service worker (Week 8): keeps the app shell on the phone. When a new
// version is deployed it installs in the background and the page reloads
// once to use it, so a push shows up on the next open.
registerSW({ immediate: true })

// When the address already names a view (?model=gfs&product=cape), ask
// for its run lookups now, while the page draws, instead of after the map
// screen appears (Week 12). The lookups are shared, so the map screen
// picks up the same answers; a failure here is ignored and the map screen
// asks again and shows the error itself.
{
  const { screen, model, productId } = useAppStore.getState()
  if (screen === 'map') loadProductRuns(model, productId).catch(() => {})
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
