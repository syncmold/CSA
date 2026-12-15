import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './global.css'
import './i18n'
import { App } from './App'
import { watchWindowErrors } from './usage/tracker'

// 使用紀錄 (Q163): errors nobody caught go to the 系統監控 page.
watchWindowErrors()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
