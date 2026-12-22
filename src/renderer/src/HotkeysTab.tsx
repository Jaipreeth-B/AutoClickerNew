import type { ReactNode } from 'react'
import { comboLabel } from '../../shared/keys'
import { defaultSettings } from '../../shared/settings'
import type { HotkeyAction } from '../../shared/types'
import type { TabProps } from './ClickerTab'
import { KeyCapture } from './controls'

const ACTIONS: { id: HotkeyAction; title: string; hint: string }[] = [
  { id: 'start', title: 'Start', hint: 'Starts clicking right away. Use the same key as Stop to switch on and off.' },
  { id: 'stop', title: 'Stop', hint: 'Stops clicking, recording or a countdown.' },
  { id: 'record', title: 'Record', hint: 'Starts and finishes recording your clicks.' },
  { id: 'capture', title: 'Add pointer position', hint: 'Saves the spot under your pointer.' },
  { id: 'mirror', title: 'Live mirroring', hint: 'Turns mirroring between windows on and off.' }
]

export function HotkeysTab({ state, save }: TabProps): ReactNode {
  const { hotkeys } = state.settings
  return (
    <section className="card">
      <div className="card-head">
        <h2>Hotkeys</h2>
        <button type="button" onClick={() => save({ hotkeys: defaultSettings().hotkeys })}>
          Reset to defaults
        </button>
      </div>
      <p>These work from any program, even when AutoClicker is minimized. Click a key to change it.</p>
      <ul className="hotkeys">
        {ACTIONS.map((a) => (
          <li key={a.id}>
            <span>
              <strong>{a.title}</strong>
              <small>{a.hint}</small>
              {state.hotkeyErrors[a.id] && <small className="error">{state.hotkeyErrors[a.id]}</small>}
            </span>
            <KeyCapture className="key" label={`Change the ${a.title} hotkey`} onCapture={(combo) => save({ hotkeys: { ...hotkeys, [a.id]: combo } })}>
              {comboLabel(hotkeys[a.id])}
            </KeyCapture>
          </li>
        ))}
      </ul>
    </section>
  )
}
