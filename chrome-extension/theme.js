// The light or dark theme of the side panel and the DevTools tab. It is one choice, shared with the desktop app through
// the background worker. Until one is made, the side panel follows the browser and the DevTools tab the developer tools.
(() => {
  const root = document.documentElement
  const KEY = 'promptpro_theme' // this page's copy, so that it opens in the right theme without waiting
  const light = matchMedia('(prefers-color-scheme: light)')
  const tools = globalThis.chrome?.devtools?.panels
  const extension = globalThis.chrome?.runtime?.id ? chrome : null
  let mode = localStorage.getItem(KEY) || 'system'
  let asked = 0, answered = 0

  const show = () => root.classList.toggle('light', mode === 'light' || (mode !== 'dark' && (tools ? tools.themeName !== 'dark' : light.matches)))
  const take = next => {
    if (!['system', 'light', 'dark'].includes(next)) return
    mode = next
    localStorage.setItem(KEY, next)
    show()
  }
  const ask = message => {
    const turn = ++asked
    extension?.runtime.sendMessage(message, reply => {
      void chrome.runtime.lastError
      answered = turn
      if (turn === asked) take(reply?.theme) // an older answer must not undo a newer click
    })
  }
  const look = () => ask({ action: 'GET_THEME' })

  show()
  look()
  light.addEventListener('change', show)
  extension?.storage.onChanged.addListener(changes => {
    if (changes.theme && answered === asked) take(changes.theme.newValue) // while asking, the answer decides
  })
  // The app may have changed it: look when the person comes to the panel.
  window.addEventListener('focus', look)
  root.addEventListener('pointerenter', look)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') look() })
  document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('btn-theme').addEventListener('click', () => {
      take(root.classList.contains('light') ? 'dark' : 'light')
      ask({ action: 'SET_THEME', theme: mode })
    })
  })
})()
