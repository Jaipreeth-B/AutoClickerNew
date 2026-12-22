import { useCallback, useEffect, useState, type ReactNode } from 'react'
import type { AppState, Settings } from '../../shared/types'
import { ClickerTab } from './ClickerTab'
import { Cockpit } from './Cockpit'
import { api } from './controls'
import { HotkeysTab } from './HotkeysTab'
import { MacrosTab } from './MacrosTab'
import { WindowsTab } from './WindowsTab'

type Tab = 'clicker' | 'macros' | 'windows' | 'hotkeys'

export function App(): ReactNode {
  const [state, setState] = useState<AppState | null>(null)
  const [tab, setTab] = useState<Tab>('clicker')

  useEffect(() => {
    const off = api.onState(setState)
    void api.getState().then((s) => {
      setState(s)
      // Returning users mostly want to start something they saved.
      if (s.macros.length > 0) setTab('macros')
    })
    return off
  }, [])

  // Show edits at once; the main process sends back the checked version.
  const save = useCallback((patch: Partial<Settings>) => {
    setState((s) => s && { ...s, settings: { ...s.settings, ...patch } })
    api.save(patch)
  }, [])

  if (!state) return null
  const busy = state.phase !== 'idle'
  const tabs: { id: Tab; label: string }[] = [
    { id: 'clicker', label: 'Clicker' },
    { id: 'macros', label: 'My macros' },
    { id: 'windows', label: 'Multiple windows' },
    { id: 'hotkeys', label: 'Hotkeys' }
  ]

  return (
    <div className="app">
      <Cockpit state={state} />
      <div className="deck">
        <header>
          <nav role="tablist">
            {tabs.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>
                {t.label}
                {t.id === 'windows' && state.selected.length > 0 && <span className="count">{state.selected.length}</span>}
                {t.id === 'hotkeys' && Object.keys(state.hotkeyErrors).length > 0 && <span className="count bad">!</span>}
              </button>
            ))}
          </nav>
        </header>

        {state.notice && (
          <div className={`notice ${state.notice.kind}`} role="status">
            <span>{state.notice.text}</span>
            <button type="button" className="quiet" onClick={api.dismissNotice}>
              Dismiss
            </button>
          </div>
        )}

        <main>
          <fieldset key={tab} disabled={busy}>
            {tab === 'clicker' && <ClickerTab state={state} save={save} />}
            {tab === 'macros' && <MacrosTab state={state} onEdit={() => setTab('clicker')} />}
            {tab === 'windows' && <WindowsTab state={state} save={save} />}
            {tab === 'hotkeys' && <HotkeysTab state={state} save={save} />}
          </fieldset>
        </main>
      </div>
    </div>
  )
}
