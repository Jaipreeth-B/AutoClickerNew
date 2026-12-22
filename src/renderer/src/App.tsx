import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { keyById } from '../../shared/keys'
import { summarize } from '../../shared/summary'
import type { AppState, Settings } from '../../shared/types'
import { ClickerTab } from './ClickerTab'
import { api, Keys } from './controls'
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
        {state.mirroring && (
          <button type="button" className="mirroring" onClick={api.mirror}>
            Mirroring {state.selected.length} windows. Stop <Keys combo={state.settings.hotkeys.mirror} />
          </button>
        )}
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
        <fieldset disabled={busy}>
          {tab === 'clicker' && <ClickerTab state={state} save={save} />}
          {tab === 'macros' && <MacrosTab state={state} onEdit={() => setTab('clicker')} />}
          {tab === 'windows' && <WindowsTab state={state} save={save} />}
          {tab === 'hotkeys' && <HotkeysTab state={state} save={save} />}
        </fieldset>
      </main>

      <ActionBar state={state} />
    </div>
  )
}

function ActionBar({ state }: { state: AppState }): ReactNode {
  const { phase, settings, countdown, progress } = state
  const { hotkeys, steps, mode, repeat } = settings

  let headline = summarize(settings, state.selected.length)
  let detail = 'Ready'
  if (phase === 'countdown') {
    detail = `Starting in ${countdown}…`
    if (mode === 'single' && settings.single.target === 'cursor') headline = 'Move your pointer to where you want the clicks.'
  } else if (phase === 'capturing') {
    detail = `Saving the position in ${countdown}…`
    headline = 'Move your pointer to the spot and hold it there.'
  } else if (phase === 'recording') {
    detail = 'Recording'
    headline = `Click your spots in order, then press ${keyById(hotkeys.record.key)?.label ?? 'the hotkey'} to finish.`
  } else if (phase === 'running') {
    const step = mode === 'sequence' ? `, step ${progress.step + 1} of ${steps.length}` : ''
    const round = repeat.kind === 'count' ? `Round ${progress.loop} of ${repeat.count}` : `Round ${progress.loop}`
    detail = `Running. ${round}${step}`
  }

  return (
    <footer className={phase}>
      <p>
        <strong>{headline}</strong>
        <span>{detail}</span>
      </p>
      {phase === 'idle' ? (
        <button type="button" className="go" onClick={api.start}>
          Start <Keys combo={hotkeys.start} />
        </button>
      ) : (
        <button type="button" className="go halt" onClick={api.stop}>
          Stop <Keys combo={phase === 'recording' ? hotkeys.record : hotkeys.stop} />
        </button>
      )}
    </footer>
  )
}
