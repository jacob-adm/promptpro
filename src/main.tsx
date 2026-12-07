import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { DeckWindow } from './deck/DeckWindow'
import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {new URLSearchParams(window.location.search).has('deck') ? <DeckWindow /> : <App />}
  </React.StrictMode>,
) 