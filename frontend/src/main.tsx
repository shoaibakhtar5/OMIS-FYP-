import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { trackActivity } from './api/activity'
import ToastProvider from './components/Toast/ToastProvider'
import AppRoutes from './routes/AppRoutes'
import CurrentUserProvider from './routes/CurrentUserProvider'
import '@fontsource/ibm-plex-sans/400.css'
import '@fontsource/ibm-plex-sans/500.css'
import '@fontsource/ibm-plex-sans/600.css'
import '@fontsource/ibm-plex-serif/500.css'
import '@fontsource/ibm-plex-serif/600.css'
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/noto-nastaliq-urdu/400.css'
import './styles/global.css'

trackActivity()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <CurrentUserProvider>
        <ToastProvider>
          <AppRoutes />
        </ToastProvider>
      </CurrentUserProvider>
    </BrowserRouter>
  </StrictMode>,
)
