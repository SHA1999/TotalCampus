'use client'

import { Tooltip } from './Tooltip'
import { Moon, Sun } from 'lucide-react'
import { useEffect, useState } from 'react'

export function ThemeSelector() {
  const [dark, setDark] = useState(false)
  useEffect(() => {
    setDark(document.documentElement.dataset.theme === 'dark')
  }, [])

  function choose(theme: 'light' | 'dark') {
    document.documentElement.dataset.theme = theme
    setDark(theme === 'dark')
    try {
      localStorage.setItem('tc-theme', theme)
    } catch {
      // The current page still works when browser storage is disabled.
    }
  }

  return (
    <div className="theme-selector" role="group" aria-label="Theme">
      <Tooltip label="Light theme">
        <button
          type="button"

          aria-label="Light theme"
          aria-pressed={!dark}
          onClick={() => choose('light')}
        >
          <Sun size={16} />
        </button>
      </Tooltip>
      <Tooltip label="Dark theme">
        <button
          type="button"

          aria-label="Dark theme"
          aria-pressed={dark}
          onClick={() => choose('dark')}
        >
          <Moon size={16} />
        </button>
      </Tooltip>
    </div>
  )
}
