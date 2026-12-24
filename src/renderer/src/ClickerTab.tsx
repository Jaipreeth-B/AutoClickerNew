import { useState, type ReactNode } from 'react'
import { comboLabel } from '../../shared/keys'
import { DEFAULT_DELAY } from '../../shared/settings'
import type { AppState, ClickStep, Settings, Step } from '../../shared/types'
import { NameForm } from './MacrosTab'
import { api, ButtonSelect, Choice, ClickTypeSelect, Duration, KeyCapture, Keys, NumberField, Segmented, Switch } from './controls'

export interface TabProps {
  state: AppState
  save: (patch: Partial<Settings>) => void
}

export function ClickerTab({ state, save }: TabProps): ReactNode {
  const { settings } = state
  return (
    <>
      <SaveBar state={state} />
      <Segmented
        label="What to click"
        value={settings.mode}
        options={[
          { value: 'single', label: 'One spot' },
          { value: 'sequence', label: 'Several spots in order' }
        ]}
        onChange={(mode) => save({ mode })}
      />
      {settings.mode === 'single' ? <Single state={state} save={save} /> : <Sequence state={state} save={save} />}
      <RepeatCard state={state} save={save} />
    </>
  )
}

/** Keeps the current clicks as a macro, so they never have to be set up again. */
function SaveBar({ state }: { state: AppState }): ReactNode {
  const { settings, macros, unsaved } = state
  const open = macros.find((m) => m.id === settings.openMacro)
  if (!unsaved) return open ? <p className="save-bar">Saved as <strong>{open.name}</strong></p> : null
  return (
    <div className="save-bar">
      {open ? (
        <>
          <span>
            <strong>{open.name}</strong> has changes
          </span>
          <button type="button" className="primary" onClick={api.updateMacro}>
            Save changes
          </button>
        </>
      ) : (
        <span>Keep these clicks for next time</span>
      )}
      <NameForm action={open ? 'Save as new' : 'Save'} onSubmit={api.saveMacro} />
    </div>
  )
}

function Single({ state, save }: TabProps): ReactNode {
  const { single, hotkeys } = state.settings
  // Choosing a preset resets the wait box, so it shows the new value in its best unit.
  const [preset, setPreset] = useState(0)
  const set = (patch: Partial<Settings['single']>): void => save({ single: { ...single, ...patch } })
  return (
    <section className="card">
      <h2>Where to click</h2>
      <div className="choices">
        <Choice
          name="target"
          checked={single.target === 'cursor'}
          title="Current pointer location"
          hint="Clicks wherever your pointer is, even as you move it."
          onSelect={() => set({ target: 'cursor' })}
        />
        <Choice
          name="target"
          checked={single.target === 'point'}
          title="A picked location"
          hint="Always clicks the same spot on the screen."
          onSelect={() => set({ target: 'point' })}
        >
          <div className="picked">
            <span>{single.point ? <Position {...single.point} /> : 'No spot picked yet'}</span>
            <button type="button" className="primary" onClick={api.pick}>
              Pick on screen
            </button>
            <button type="button" onClick={api.capture}>
              Use pointer position <Keys combo={hotkeys.capture} />
            </button>
          </div>
        </Choice>
      </div>
      <div className="fields">
        <div className="field">
          <span>Click with</span>
          <ButtonSelect value={single.button} onChange={(button) => set({ button })} />
          <ClickTypeSelect double={single.double} onChange={(double) => set({ double })} />
        </div>
        <div className="field">
          <span>Wait between clicks</span>
          <Duration key={preset} label="Wait between clicks" ms={single.intervalMs} onChange={(intervalMs) => set({ intervalMs })} />
        </div>
      </div>
      <div className="speeds" role="group" aria-label="Speed">
        {SPEEDS.map((s) => (
          <button key={s.ms} type="button" aria-pressed={single.intervalMs === s.ms} onClick={() => (set({ intervalMs: s.ms }), setPreset(preset + 1))}>
            <strong>{s.name}</strong>
            <small>{s.hint}</small>
          </button>
        ))}
      </div>
    </section>
  )
}

const SPEEDS = [
  { name: 'Steady', hint: '1 per second', ms: 1000 },
  { name: 'Quick', hint: '10 per second', ms: 100 },
  { name: 'Rapid', hint: '50 per second', ms: 20 },
  { name: 'Overdrive', hint: 'As fast as it goes', ms: 1 }
]

const Position = ({ x, y, anchor }: Pick<ClickStep, 'x' | 'y' | 'anchor'>): ReactNode => (
  <>
    <span className="xy">
      {x}, {y}
    </span>
    {anchor?.title && <small title={anchor.title}>in {anchor.title}</small>}
  </>
)

function Sequence({ state, save }: TabProps): ReactNode {
  const { settings, phase, progress } = state
  const { steps, hotkeys } = settings
  const [waitAll, setWaitAll] = useState(DEFAULT_DELAY)
  const setSteps = (next: Step[]): void => save({ steps: next })
  const update = (id: string, patch: Partial<ClickStep>): void => setSteps(steps.map((s) => (s.id === id ? ({ ...s, ...patch } as Step) : s)))
  const move = (from: number, to: number): void => {
    const next = [...steps]
    next.splice(to, 0, ...next.splice(from, 1))
    setSteps(next)
  }

  return (
    <section className="card">
      <h2>Your list</h2>
      <div className="toolbar">
        <button type="button" className="primary" onClick={api.record}>
          <span className="dot" /> Record my clicks <Keys combo={hotkeys.record} />
        </button>
        <button type="button" onClick={api.pick}>
          Pick on screen
        </button>
        <button type="button" onClick={api.capture}>
          Use pointer position <Keys combo={hotkeys.capture} />
        </button>
        <KeyCapture
          onCapture={(combo) =>
            setSteps([...steps, { id: crypto.randomUUID(), kind: 'key', combo, delayMs: steps.at(-1)?.delayMs ?? DEFAULT_DELAY }])
          }
        >
          Add a key press
        </KeyCapture>
      </div>
      <Switch
        checked={settings.recordKeys}
        label="Record key presses too"
        hint="Anyone you share the macro with can see the keys, so don't type passwords while recording."
        onChange={(recordKeys) => save({ recordKeys })}
      />

      {steps.length === 0 ? (
        <div className="empty">
          <strong>Nothing here yet</strong>
          <p>Press Record and click the way you normally would. Or choose Pick on screen, click each spot, and press Enter when you are done.</p>
        </div>
      ) : (
        <>
          <div className="list">
            <ol>
              {steps.map((s, i) => (
                <li key={s.id} className={phase === 'running' && progress.step === i ? 'now' : ''}>
                  <span className="pin">{i + 1}</span>
                  <div className="what">
                    {s.kind === 'click' ? <Position {...s} /> : <>Press <kbd>{comboLabel(s.combo)}</kbd></>}
                  </div>
                  {s.kind === 'click' && (
                    <>
                      <ButtonSelect value={s.button} onChange={(button) => update(s.id, { button })} />
                      <ClickTypeSelect double={s.double} onChange={(double) => update(s.id, { double })} />
                    </>
                  )}
                  <span className="wait">
                    then wait <Duration label={`Wait after step ${i + 1}`} ms={s.delayMs} onChange={(delayMs) => update(s.id, { delayMs })} />
                  </span>
                  <span className="row-actions">
                    <button type="button" className="quiet" disabled={i === 0} aria-label={`Move step ${i + 1} up`} onClick={() => move(i, i - 1)}>
                      ↑
                    </button>
                    <button type="button" className="quiet" disabled={i === steps.length - 1} aria-label={`Move step ${i + 1} down`} onClick={() => move(i, i + 1)}>
                      ↓
                    </button>
                    <button type="button" className="quiet" aria-label={`Remove step ${i + 1}`} onClick={() => setSteps(steps.filter((x) => x.id !== s.id))}>
                      ✕
                    </button>
                  </span>
                </li>
              ))}
            </ol>
          </div>
          <div className="below-list">
            <ScreenMap state={state} />
            <div className="bulk">
              <div className="field">
                <span>Same wait for every step</span>
                <Duration label="Same wait for every step" ms={waitAll} onChange={setWaitAll} />
                <button type="button" onClick={() => setSteps(steps.map((s) => ({ ...s, delayMs: waitAll })))}>
                  Apply
                </button>
              </div>
              <button type="button" className="danger" onClick={() => setSteps([])}>
                Clear list
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  )
}

/** A small picture of the screen with the numbered spots on it. */
function ScreenMap({ state }: { state: AppState }): ReactNode {
  const { screen, settings } = state
  const spots = settings.steps.flatMap((s, i) => (s.kind === 'click' ? [{ x: s.x - screen.x, y: s.y - screen.y, n: i + 1 }] : []))
  if (spots.length === 0) return null
  const unit = screen.width / 100
  return (
    <svg className="map" viewBox={`0 0 ${screen.width} ${screen.height}`} role="img" aria-label="Your spots on the screen, in order">
      <polyline points={spots.map((p) => `${p.x},${p.y}`).join(' ')} strokeWidth={unit * 0.5} />
      {spots.map((p) => (
        <g key={p.n}>
          <circle cx={p.x} cy={p.y} r={unit * 3.4} />
          <text x={p.x} y={p.y} fontSize={unit * 4} textAnchor="middle" dominantBaseline="central">
            {p.n}
          </text>
        </g>
      ))}
    </svg>
  )
}

function RepeatCard({ state, save }: TabProps): ReactNode {
  const { repeat, mode, hotkeys } = state.settings
  const set = (patch: Partial<Settings['repeat']>): void => save({ repeat: { ...repeat, ...patch } })
  return (
    <section className="card">
      <h2>Repeat</h2>
      <div className="choices">
        <Choice
          name="repeat"
          checked={repeat.kind === 'forever'}
          title="Until I stop it"
          hint={`Loops until you press ${comboLabel(hotkeys.stop)}.`}
          onSelect={() => set({ kind: 'forever' })}
        />
        <Choice
          name="repeat"
          checked={repeat.kind === 'count'}
          title="A set number of times"
          hint={mode === 'sequence' ? 'Plays the whole list this many times.' : 'Clicks this many times, then stops.'}
          onSelect={() => set({ kind: 'count' })}
        >
          <div className="picked">
            <NumberField label="Number of times" value={repeat.count} min={1} max={1_000_000} onChange={(n) => set({ count: Math.round(n) })} /> times
          </div>
        </Choice>
      </div>
    </section>
  )
}
