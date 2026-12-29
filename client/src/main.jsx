import React from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import './index.css'
import App from './App'
createRoot(document.getElementById('root')).render(<App />)
if (import.meta.env.PROD && navigator.serviceWorker)
  navigator.serviceWorker.register('/sw.js').catch(() => {})
// Mobile browsers may pan the visual viewport as well as shrink it.
const viewport = window.visualViewport
if (viewport) {
  let frame
  const syncViewport = () => {
    const style = document.documentElement.style
    // Preserve native pinch zoom and panning.
    if (Math.abs(viewport.scale - 1) > 0.01) return
    style.setProperty('--height', viewport.height + 'px')
    style.setProperty('--viewport-top', viewport.offsetTop + 'px')
  }
  const schedule = () => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(syncViewport)
  }
  viewport.addEventListener('resize', schedule)
  viewport.addEventListener('scroll', schedule)
  window.addEventListener('pageshow', schedule)
  syncViewport()
}
