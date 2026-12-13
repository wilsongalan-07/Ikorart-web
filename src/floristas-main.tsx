import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/instrument-serif/400.css'
import '@fontsource-variable/inter'
import './ikorart.css'
import './panel.css'
import Floristas from './Floristas'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Floristas />
  </StrictMode>,
)
