import React from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import './index.css'
import App from './App'
createRoot(document.getElementById('root')).render(<App />)
if (import.meta.env.PROD && navigator.serviceWorker)
  navigator.serviceWorker.register('/sw.js').catch(() => {})
if (window.visualViewport) {
  const resize = () => {
    document.documentElement.style.setProperty(
      '--height',
      window.visualViewport.height + 'px',
    )
    window.scrollTo(0, 0)
  }
  window.visualViewport.addEventListener('resize', resize)
  resize()
}
