import type { ReactNode } from 'react'
import type { Settings } from '../../shared/types'
import type { TabProps } from './ClickerTab'
import { api, Choice, Keys, Switch } from './controls'

export function WindowsTab({ state, save }: TabProps): ReactNode {
  const { settings, windows, selected, mirroring } = state
  const { multibox, hotkeys } = settings
  const set = (patch: Partial<Settings['multibox']>): void => save({ multibox: { ...multibox, ...patch } })

  return (
    <>
      <section className="card">
        <div className="card-head">
          <h2>1. Tick the windows to control</h2>
          <button type="button" onClick={api.refreshWindows}>
            Refresh
          </button>
        </div>
        {windows.length === 0 ? (
          <div className="empty">
            <strong>No open windows found</strong>
            <p>Open the programs you want to control, then press Refresh.</p>
          </div>
        ) : (
          <ul className="windows">
            {windows.map((w) => (
              <li key={w.id}>
                <label>
                  <input type="checkbox" checked={selected.includes(w.id)} onChange={() => api.toggleWindow(w.id)} />
                  <span className="name">{w.title}</span>
                  <small>
                    {w.app} {w.minimized ? '(minimized, restore it first)' : `${w.width} × ${w.height}`}
                  </small>
                </label>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <h2>2. Choose what they share</h2>
        <div className="share">
          <div>
            <h3>Mirror me live</h3>
            <p>What you do in one ticked window happens in all the others at the same moment.</p>
            <Switch checked={multibox.mirrorKeys} label="Keyboard" onChange={(mirrorKeys) => set({ mirrorKeys })} />
            <Switch checked={multibox.mirrorMouse} label="Mouse clicks, drags and scrolling" onChange={(mirrorMouse) => set({ mirrorMouse })} />
            <button type="button" className={mirroring ? 'danger' : 'primary'} onClick={api.mirror}>
              {mirroring ? 'Stop mirroring' : 'Start mirroring'} <Keys combo={hotkeys.mirror} />
            </button>
          </div>
          <div>
            <h3>Play my clicks in all of them</h3>
            <p>The Start button plays your clicks and key presses in every ticked window.</p>
            <Switch checked={multibox.enabled} label="Play in all ticked windows" onChange={(enabled) => set({ enabled })} />
            <fieldset disabled={!multibox.enabled} className="choices stacked">
              <Choice
                name="delivery"
                checked={multibox.delivery === 'background'}
                title="In the background"
                hint="All windows at once, and your mouse stays free. Some programs ignore it."
                onSelect={() => set({ delivery: 'background' })}
              />
              <Choice
                name="delivery"
                checked={multibox.delivery === 'focus'}
                title="One after another"
                hint="Brings each window to the front and really clicks. Works almost everywhere."
                onSelect={() => set({ delivery: 'focus' })}
              />
            </fieldset>
          </div>
        </div>
        <Switch
          checked={multibox.scale}
          label="Adjust positions to each window's size"
          hint="Keeps clicks on target when the windows are not the same size."
          onChange={(scale) => set({ scale })}
        />
      </section>
    </>
  )
}
