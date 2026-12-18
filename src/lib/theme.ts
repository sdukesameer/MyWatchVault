import { useEffect, useState } from 'react'

export type ThemePref = 'dark' | 'light' | 'system'
const KEY = 'wv2_theme'

export function applyTheme(pref: ThemePref) {
  const dark = pref === 'dark' || (pref === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#07080d' : '#f5f6fa')
}

export function readTheme(): ThemePref {
  const v = localStorage.getItem(KEY)
  // v1 stored 'light'/'dark' under its own key; honour it once.
  const legacy = localStorage.getItem('watchvault_theme')
  return v === 'dark' || v === 'light' || v === 'system' ? v : legacy === 'light' ? 'light' : 'dark'
}

export function useTheme() {
  const [pref, setPref] = useState<ThemePref>(readTheme)
  useEffect(() => {
    localStorage.setItem(KEY, pref)
    applyTheme(pref)
    if (pref !== 'system') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const on = () => applyTheme('system')
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [pref])
  return [pref, setPref] as const
}
