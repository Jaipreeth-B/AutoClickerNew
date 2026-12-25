import { useState, type ReactNode } from 'react'
import { comboLabel, keyById, MOD_KEYS, MODS, sameCombo, type Combo, type Mod } from '../../shared/keys'
import type { Settings } from '../../shared/types'
import { KeyCapture } from './controls'

/** A row lists key ids, with an optional width in key units after a colon. */
const ROWS = [
  'Escape F1 F2 F3 F4 F5 F6 F7 F8 F9 F10 F11 F12 Delete:2',
  'Backquote Digit1 Digit2 Digit3 Digit4 Digit5 Digit6 Digit7 Digit8 Digit9 Digit0 Minus Equal Backspace:2',
  'Tab:1.5 KeyQ KeyW KeyE KeyR KeyT KeyY KeyU KeyI KeyO KeyP BracketLeft BracketRight Backslash:1.5',
  'KeyA KeyS KeyD KeyF KeyG KeyH KeyJ KeyK KeyL Semicolon Quote Enter:4',
  'KeyZ KeyX KeyC KeyV KeyB KeyN KeyM Comma Period Slash Insert:1.2 Home:1.5 End:1.2 PageUp:1.5 PageDown:1.5',
  'mods Space:6 ArrowLeft ArrowUp ArrowDown ArrowRight'
].map((row) => row.split(' ').map((k) => ({ id: k.split(':')[0], width: Number(k.split(':')[1] ?? 1) })))
const SHORT: Record<string, string> = { Backspace: '⌫', PageUp: 'PgUp', PageDown: 'PgDn', Insert: 'Ins', Delete: 'Del' }

/** Choose keys by clicking them. Ctrl, Shift and Alt are switched on first and apply to the next key. */
export function Keyboard(props: { hotkeys: Settings['hotkeys']; onPick: (combo: Combo) => void }): ReactNode {
  const [mods, setMods] = useState<Mod[]>([])
  const pick = (key: string): void => {
    props.onPick({ key, mods })
    setMods([])
  }
  return (
    <div className="keyboard">
      <div className="keys" role="group" aria-label="Keyboard">
        {ROWS.map((row, i) => (
          <div key={i}>
            {row.map(({ id, width }) => {
              if (id === 'mods')
                return MODS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    className="cap mod"
                    style={{ flexGrow: 1.7 }}
                    aria-pressed={mods.includes(m)}
                    onClick={() => setMods(mods.includes(m) ? mods.filter((x) => x !== m) : MODS.filter((x) => x === m || mods.includes(x)))}
                  >
                    {MOD_KEYS[m].label}
                  </button>
                ))
              const taken = Object.values(props.hotkeys).some((h) => sameCombo(h, { key: id, mods }))
              const label = keyById(id)!.label
              return (
                <button
                  key={id}
                  type="button"
                  className="cap"
                  style={{ flexGrow: width }}
                  disabled={taken}
                  title={taken ? 'One of AutoClicker’s own hotkeys' : label}
                  aria-label={label}
                  onClick={() => pick(id)}
                >
                  {SHORT[id] ?? label}
                </button>
              )
            })}
          </div>
        ))}
      </div>
      <div className="keyboard-foot">
        <small>{mods.length > 0 ? `Now choose the key to press with ${mods.map((m) => MOD_KEYS[m].label).join(' + ')}.` : 'Click a key to add it. For a combination, click Ctrl, Shift or Alt first.'}</small>
        <KeyCapture onCapture={props.onPick}>Use my own keyboard</KeyCapture>
      </div>
    </div>
  )
}

/** The chosen keys in the order they are pressed. */
export function KeyChips(props: { combos: Combo[]; now?: number; onRemove: (index: number) => void }): ReactNode {
  return (
    <ol className="chips">
      {props.combos.map((c, i) => (
        <li key={i} className={props.now === i ? 'now' : ''}>
          {comboLabel(c)}
          <button type="button" className="quiet" aria-label={`Remove key ${i + 1}, ${comboLabel(c)}`} onClick={() => props.onRemove(i)}>
            ✕
          </button>
        </li>
      ))}
    </ol>
  )
}
