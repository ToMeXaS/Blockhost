import '@fontsource-variable/ibm-plex-sans'
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/500.css'
import '@fontsource/ibm-plex-mono/600.css'
import './assets/main.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { ToastProvider } from './components/Toaster'
import { TooltipLayer } from './components/Tooltip'
import { showScrollbarsWhileScrolling } from './lib/scrollbars'

showScrollbarsWhileScrolling(document, 800, document.documentElement)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToastProvider>
      <App />
      <TooltipLayer />
    </ToastProvider>
  </StrictMode>
)
