import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { comboLabel } from '../../shared/keys'
import { longDuration, summarize } from '../../shared/summary'
import type { AppState } from '../../shared/types'
import { api, Keys } from './controls'
import { MechaHead } from './MechaHead'

const SEGMENTS = 45
const SWEEP = 270
const TICKS = [1, 10, 100, 1000]
/** Speeds run from one every few seconds to a thousand a second, so the gauge is logarithmic. */
const position = (rate: number): number => Math.min(1, Math.log10(1 + rate) / Math.log10(1 + 1000))
const angle = (at: number): number => at * SWEEP - SWEEP / 2

const TRACE_POINTS = 50
interface Live {
  rate: number
  seconds: number
  /** The rate at each of the last moments, oldest first. */
  trace: number[]
}

/** Actions per second over the last moments, and the time since the run began. */
function useLiveRate(running: boolean, actions: number): Live {
  const latest = useRef(actions)
  latest.current = actions
  const [live, setLive] = useState<Live>({ rate: 0, seconds: 0, trace: [] })
  useEffect(() => {
    if (!running) return
    const began = performance.now()
    let samples = [{ at: began, actions: 0 }]
    let trace: number[] = []
    let ticks = 0
    setLive({ rate: 0, seconds: 0, trace })
    const timer = setInterval(() => {
      const at = performance.now()
      samples = [...samples.filter((s) => at - s.at < 1500), { at, actions: latest.current }]
      const recent = latest.current - samples[0].actions
      const seconds = (at - began) / 1000
      // Slow runs have too few clicks in the window to measure, so use the whole run.
      const rate = recent >= 3 ? recent / ((at - samples[0].at) / 1000) : latest.current / Math.max(seconds, 1)
      if (ticks++ % 2 === 0) trace = [...trace, rate].slice(-TRACE_POINTS)
      setLive({ rate, seconds, trace })
    }, 100)
    return () => clearInterval(timer)
  }, [running])
  return live
}

/** Milliseconds until a moment, updated every second. */
function useTimeLeft(moment: number | null): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (moment === null) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [moment])
  return moment === null ? 0 : Math.max(0, moment - now)
}

const showRate = (r: number): string => (r >= 99.5 ? r.toFixed(0) : r.toFixed(1))
const showTime = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** Always on screen: what the app will do, what it is doing, how fast, and the start button. */
export function Cockpit({ state }: { state: AppState }): ReactNode {
  const { phase, settings, countdown, progress, mirroring, selected, startsAt } = state
  const { hotkeys, steps, mode, repeat, single } = settings
  const running = phase === 'running'
  const { rate, seconds, trace } = useLiveRate(running, progress.actions)

  const waitLeft = useTimeLeft(phase === 'scheduled' ? startsAt : null)

  let status = mirroring ? `Mirroring ${selected.length} windows` : 'Ready'
  let headline = summarize(settings, selected.length)
  if (phase === 'scheduled') {
    status = `Starts at ${new Date(startsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
  } else if (phase === 'countdown') {
    status = 'Starting'
    if (mode === 'keys') headline = 'Click the window that should get the keys.'
    if (mode === 'single' && single.target === 'cursor') headline = 'Move your pointer to where you want the clicks.'
  } else if (phase === 'capturing') {
    status = 'Saving position'
    headline = 'Move your pointer to the spot and hold it there.'
  } else if (phase === 'recording') {
    status = 'Recording'
    headline = `Click your spots in order, then press ${comboLabel(hotkeys.record)} to finish.`
  } else if (phase === 'picking') {
    status = 'Picking'
  } else if (running) {
    status = 'Running'
  }

  const counting = phase === 'countdown' || phase === 'capturing'
  const fraction = running ? position(rate) : counting ? 1 - countdown / 3 : 0
  const lit = Math.round(fraction * SEGMENTS)

  const lastRun = phase === 'idle' && progress.actions > 0

  return (
    <aside className={`cockpit ${phase} ${mirroring && phase === 'idle' ? 'linked' : ''}`} style={{ '--heat': running ? fraction : 0 } as CSSProperties}>
      <div className="core">
        <svg className="gauge" viewBox="0 0 300 300" aria-hidden="true">
          <circle className="spin" cx="150" cy="150" r="115" />
          {Array.from({ length: SEGMENTS }, (_, i) => (
            <path
              key={i}
              className={i < lit ? 'seg lit' : 'seg'}
              d="M146.6 12 L153.4 12 L152.6 30 L147.4 30 Z"
              transform={`rotate(${angle((i + 0.5) / SEGMENTS)} 150 150)`}
            />
          ))}
          {TICKS.map((t) => {
            const a = ((angle(position(t)) - 90) * Math.PI) / 180
            return (
              <text key={t} x={150 + 101 * Math.cos(a)} y={150 + 101 * Math.sin(a)} textAnchor="middle" dominantBaseline="central">
                {t}
              </text>
            )
          })}
        </svg>
        <MechaHead />
        {counting && (
          <span key={countdown} className="count-in">
            {countdown}
          </span>
        )}
        <p className="speed">
          {phase === 'scheduled' ? (
            <>
              <strong className="wait-left">{longDuration(waitLeft)}</strong>
              <span>until it starts</span>
            </>
          ) : (
            <>
              <strong>{showRate(running || lastRun ? rate : 0)}</strong>
              <span>{lastRun ? 'per second, last run' : 'per second'}</span>
            </>
          )}
        </p>
      </div>

      <p className="status" role="status">
        <span className="lamp" />
        {status}
      </p>
      <p className="headline">{headline}</p>
      {mirroring && (
        <button type="button" className="mirroring" onClick={api.mirror}>
          Stop mirroring <Keys combo={hotkeys.mirror} />
        </button>
      )}

      <Trace trace={trace} />

      <dl className="readouts">
        <div>
          <dt>Done</dt>
          <dd>{progress.actions.toLocaleString('en')}</dd>
        </div>
        <div>
          <dt>Round</dt>
          <dd>
            {progress.loop.toLocaleString('en')}
            <small>/{repeat.kind === 'count' ? repeat.count.toLocaleString('en') : '∞'}</small>
          </dd>
        </div>
        {mode === 'sequence' ? (
          <div>
            <dt>Step</dt>
            <dd>
              {running ? progress.step + 1 : 0}
              <small>/{steps.length}</small>
            </dd>
          </div>
        ) : (
          <div>
            <dt>Time</dt>
            <dd>{showTime(seconds)}</dd>
          </div>
        )}
      </dl>

      {phase === 'idle' ? (
        <button type="button" className="go" onClick={api.start}>
          Start <Keys combo={hotkeys.start} />
        </button>
      ) : (
        <button type="button" className="go halt" onClick={api.stop}>
          Stop <Keys combo={phase === 'recording' ? hotkeys.record : hotkeys.stop} />
        </button>
      )}
    </aside>
  )
}

/** The speed over the last ten seconds, newest at the right. */
function Trace({ trace }: { trace: number[] }): ReactNode {
  const peak = Math.max(...trace, 0)
  return (
    <div className="trace">
      <p>
        <span>Last 10 seconds</span>
        <span>Peak {showRate(peak)}</span>
      </p>
      <svg viewBox={`0 0 ${TRACE_POINTS * 6} 74`} preserveAspectRatio="none" role="img" aria-label={`Speed over the last 10 seconds, peak ${showRate(peak)} per second`}>
        {trace.map((rate, i) => {
          const height = peak ? Math.max(1, (rate / peak) * 70) : 1
          return <rect key={i} x={(TRACE_POINTS - trace.length + i) * 6} y={74 - height} width={4} height={height} />
        })}
      </svg>
    </div>
  )
}
