import { useState, type ReactNode } from 'react'
import { comboLabel } from '../../shared/keys'
import { DEFAULT_DELAY, MAX_DELAY } from '../../shared/settings'
import type { AppState, ClickStep, Settings, Step } from '../../shared/types'
import { KeyChips, Keyboard } from './Keyboard'
import { NameForm } from './MacrosTab'
import { api, ButtonSelect, Choice, ClickTypeSelect, Duration, Keys, NumberField, Segmented, Switch } from './controls'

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
          { value: 'keys', label: 'Keyboard keys' },
          { value: 'sequence', label: 'Several spots in order' }
        ]}
        onChange={(mode) => save({ mode })}
      />
      {settings.mode === 'single' && <Single state={state} save={save} />}
      {settings.mode === 'keys' && <KeysCard state={state} save={save} />}
      {settings.mode === 'sequence' && <Sequence state={state} save={save} />}
      <RepeatCard state={state} save={save} />
      <ScheduleCard state={state} save={save} />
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
        <span>Keep this for next time</span>
      )}
      <NameForm action={open ? 'Save as new' : 'Save'} onSubmit={api.saveMacro} />
    </div>
  )
}

function Single({ state, save }: TabProps): ReactNode {
  const { single, hotkeys } = state.settings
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
      </div>
      <Speed label="Wait between clicks" ms={single.intervalMs} onChange={(intervalMs) => set({ intervalMs })} />
    </section>
  )
}

function KeysCard({ state, save }: TabProps): ReactNode {
  const { settings, phase, progress } = state
  const { keys, hotkeys } = settings
  const set = (patch: Partial<Settings['keys']>): void => save({ keys: { ...keys, ...patch } })
  return (
    <section className="card">
      <div className="card-head">
        <h2>Keys to press</h2>
        {keys.combos.length > 0 && (
          <button type="button" className="danger" onClick={() => set({ combos: [] })}>
            Clear keys
          </button>
        )}
      </div>
      {keys.combos.length > 0 ? (
        <KeyChips combos={keys.combos} now={phase === 'running' ? progress.step : undefined} onRemove={(i) => set({ combos: keys.combos.filter((_, x) => x !== i) })} />
      ) : (
        <p>Choose one key to press again and again, or several to press in order. They go to the window you are using.</p>
      )}
      <Keyboard hotkeys={hotkeys} onPick={(combo) => set({ combos: [...keys.combos, combo] })} />
      <Speed label="Wait between keys" ms={keys.intervalMs} onChange={(intervalMs) => set({ intervalMs })} />
    </section>
  )
}

function Speed(props: { label: string; ms: number; onChange: (ms: number) => void }): ReactNode {
  // Choosing a preset resets the wait box, so it shows the new value in its best unit.
  const [preset, setPreset] = useState(0)
  return (
    <>
      <div className="field">
        <span>{props.label}</span>
        <Duration key={preset} label={props.label} ms={props.ms} onChange={props.onChange} />
      </div>
      <div className="speeds" role="group" aria-label="Speed">
        {SPEEDS.map((s) => (
          <button key={s.ms} type="button" aria-pressed={props.ms === s.ms} onClick={() => (props.onChange(s.ms), setPreset(preset + 1))}>
            <strong>{s.name}</strong>
            <small>{s.hint}</small>
          </button>
        ))}
      </div>
    </>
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
  const [choosingKey, setChoosingKey] = useState(false)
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
        <button type="button" aria-expanded={choosingKey} onClick={() => setChoosingKey(!choosingKey)}>
          {choosingKey ? 'Hide keyboard' : 'Add key presses'}
        </button>
      </div>
      {choosingKey && (
        <Keyboard
          hotkeys={hotkeys}
          onPick={(combo) => setSteps([...steps, { id: crypto.randomUUID(), kind: 'key', combo, delayMs: steps.at(-1)?.delayMs ?? DEFAULT_DELAY }])}
        />
      )}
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
  const { repeat, mode, hotkeys, schedule } = state.settings
  const set = (patch: Partial<Settings['repeat']>): void => save({ repeat: { ...repeat, ...patch } })
  return (
    <section className="card">
      <h2>Repeat</h2>
      <div className="choices three">
        <Choice
          name="repeat"
          checked={repeat.kind === 'forever'}
          title={schedule.enabled ? 'Until the end time' : 'Until I stop it'}
          hint={schedule.enabled ? `Or until you press ${comboLabel(hotkeys.stop)}.` : `Loops until you press ${comboLabel(hotkeys.stop)}.`}
          onSelect={() => set({ kind: 'forever' })}
        />
        <Choice
          name="repeat"
          checked={repeat.kind === 'count'}
          title="A set number of times"
          hint={mode === 'single' ? 'Clicks this many times, then stops.' : mode === 'keys' ? 'Presses all the keys this many times.' : 'Plays the whole list this many times.'}
          onSelect={() => set({ kind: 'count' })}
        >
          <div className="picked">
            <NumberField label="Number of times" value={repeat.count} min={1} max={1_000_000} onChange={(n) => set({ count: Math.round(n) })} /> times
          </div>
        </Choice>
        <Choice name="repeat" checked={repeat.kind === 'duration'} title="For a set time" hint="Goes on for this long, then stops." onSelect={() => set({ kind: 'duration' })}>
          <div className="picked">
            <LongDuration ms={repeat.durationMs} onChange={(durationMs) => set({ durationMs })} />
          </div>
        </Choice>
      </div>
    </section>
  )
}

/** Hours, minutes and seconds, as people think of a long stretch of time. */
function LongDuration(props: { ms: number; onChange: (ms: number) => void }): ReactNode {
  const total = Math.round(props.ms / 1000)
  const parts = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60]
  const set = (index: number, n: number): void => {
    const [h, m, s] = parts.map((p, i) => (i === index ? Math.round(n) : p))
    props.onChange(Math.min(MAX_DELAY, Math.max(1, h * 3600 + m * 60 + s) * 1000))
  }
  return (
    <span className="long-duration">
      {(['hours', 'min', 'sec'] as const).map((unit, i) => (
        <label key={unit}>
          <NumberField label={`Run time, ${unit}`} value={parts[i]} min={0} max={i === 0 ? 24 : 59} onChange={(n) => set(i, n)} /> {unit}
        </label>
      ))}
    </span>
  )
}

function ScheduleCard({ state, save }: TabProps): ReactNode {
  const { schedule } = state.settings
  const set = (patch: Partial<Settings['schedule']>): void => save({ schedule: { ...schedule, ...patch } })
  const time = (field: 'from' | 'to', label: string): ReactNode => (
    <label className="field">
      <span>{label}</span>
      <input type="time" value={schedule[field]} onChange={(e) => e.target.value && set({ [field]: e.target.value })} />
    </label>
  )
  return (
    <section className="card">
      <h2>Schedule</h2>
      <Switch checked={schedule.enabled} label="Only run between two times" hint="Press Start now, and it waits for the start time by itself." onChange={(enabled) => set({ enabled })} />
      {schedule.enabled && (
        <>
          <div className="fields">
            {time('from', 'From')}
            {time('to', schedule.to < schedule.from ? 'To (next day)' : 'To')}
            <Switch checked={schedule.daily} label="Every day" onChange={(daily) => set({ daily })} />
          </div>
          {schedule.from === schedule.to && <p className="error">Choose an end time that differs from the start time.</p>}
          <p>Keep AutoClicker open. It keeps the computer awake until the run is over, but cannot work while the screen is locked.</p>
        </>
      )}
    </section>
  )
}
