import { useEffect, useState, type ReactNode } from 'react'
import { comboLabel, IS_MAC, keyById, MODS, type Combo } from '../../shared/keys'
import { MAX_DELAY, MIN_DELAY } from '../../shared/settings'
import type { Api, MouseButton } from '../../shared/types'

export const { api } = window as unknown as { api: Api }

export function Segmented<T extends string>(props: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}): ReactNode {
  return (
    <div className="segmented" role="radiogroup" aria-label={props.label}>
      {props.options.map((o) => (
        <label key={o.value} className={o.value === props.value ? 'on' : ''}>
          <input type="radio" name={props.label} checked={o.value === props.value} onChange={() => props.onChange(o.value)} />
          {o.label}
        </label>
      ))}
    </div>
  )
}

export function Choice(props: { name: string; checked: boolean; title: string; hint: string; onSelect: () => void; children?: ReactNode }): ReactNode {
  return (
    <div className={`choice ${props.checked ? 'on' : ''}`}>
      <label>
        <input type="radio" name={props.name} checked={props.checked} onChange={props.onSelect} />
        <span>
          <strong>{props.title}</strong>
          <small>{props.hint}</small>
        </span>
      </label>
      {props.checked && props.children}
    </div>
  )
}

export function Switch(props: { checked: boolean; label: string; hint?: string; onChange: (on: boolean) => void }): ReactNode {
  return (
    <label className="switch">
      <input type="checkbox" role="switch" checked={props.checked} onChange={(e) => props.onChange(e.target.checked)} />
      <span>
        {props.label}
        {props.hint && <small>{props.hint}</small>}
      </span>
    </label>
  )
}

/** A number box that lets the user finish typing before the value is checked and applied. */
export function NumberField(props: { label: string; value: number; min: number; max: number; step?: number; onChange: (n: number) => void }): ReactNode {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = (): void => {
    const n = Number(draft)
    if (draft !== null && draft.trim() !== '' && Number.isFinite(n)) props.onChange(Math.min(props.max, Math.max(props.min, n)))
    setDraft(null)
  }
  return (
    <input
      type="number"
      aria-label={props.label}
      value={draft ?? props.value}
      min={props.min}
      max={props.max}
      step={props.step ?? 1}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
    />
  )
}

const UNITS = { ms: 1, sec: 1000, min: 60_000 }
type Unit = keyof typeof UNITS
const bestUnit = (ms: number): Unit => (ms >= 60_000 && ms % 6000 === 0 ? 'min' : ms >= 1000 && ms % 100 === 0 ? 'sec' : 'ms')

export function Duration(props: { label: string; ms: number; onChange: (ms: number) => void }): ReactNode {
  const [unit, setUnit] = useState<Unit>(bestUnit(props.ms))
  const factor = UNITS[unit]
  return (
    <span className="duration">
      <NumberField
        label={props.label}
        value={Number((props.ms / factor).toFixed(3))}
        min={MIN_DELAY / factor}
        max={MAX_DELAY / factor}
        step={unit === 'ms' ? 10 : 0.5}
        onChange={(n) => props.onChange(Math.round(n * factor))}
      />
      <select
        aria-label={`${props.label}: unit`}
        value={unit}
        onChange={(e) => {
          // Changing the unit keeps the number, as people expect "5 ms" to become "5 sec".
          const next = e.target.value as Unit
          setUnit(next)
          props.onChange(Math.min(MAX_DELAY, Math.max(MIN_DELAY, Math.round((props.ms / factor) * UNITS[next]))))
        }}
      >
        <option value="ms">ms</option>
        <option value="sec">sec</option>
        <option value="min">min</option>
      </select>
    </span>
  )
}

export function ButtonSelect(props: { value: MouseButton; onChange: (b: MouseButton) => void }): ReactNode {
  return (
    <select aria-label="Mouse button" value={props.value} onChange={(e) => props.onChange(e.target.value as MouseButton)}>
      <option value="left">Left button</option>
      <option value="right">Right button</option>
      <option value="middle">Middle button</option>
    </select>
  )
}

export function ClickTypeSelect(props: { double: boolean; onChange: (double: boolean) => void }): ReactNode {
  return (
    <select aria-label="Click type" value={props.double ? 'double' : 'single'} onChange={(e) => props.onChange(e.target.value === 'double')}>
      <option value="single">Single click</option>
      <option value="double">Double click</option>
    </select>
  )
}

/** A button that waits for the next key press and reports it. */
export function KeyCapture(props: { children: ReactNode; className?: string; label?: string; onCapture: (combo: Combo) => void }): ReactNode {
  const [listening, setListening] = useState(false)
  const { onCapture } = props

  useEffect(() => {
    if (!listening) return
    // Otherwise pressing the current hotkey would trigger it instead of reaching this page.
    api.suspendHotkeys(true)
    const onKey = (e: KeyboardEvent): void => {
      e.preventDefault()
      e.stopPropagation()
      if (!keyById(e.code)) return
      const held = { ctrl: IS_MAC ? e.metaKey : e.ctrlKey, shift: e.shiftKey, alt: e.altKey }
      onCapture({ key: e.code, mods: MODS.filter((m) => held[m]) })
      setListening(false)
    }
    const cancel = (): void => setListening(false)
    addEventListener('keydown', onKey, true)
    addEventListener('mousedown', cancel, true)
    addEventListener('blur', cancel)
    return () => {
      removeEventListener('keydown', onKey, true)
      removeEventListener('mousedown', cancel, true)
      removeEventListener('blur', cancel)
      api.suspendHotkeys(false)
    }
  }, [listening, onCapture])

  return (
    <button type="button" className={`${props.className ?? ''} ${listening ? 'listening' : ''}`} aria-label={props.label} onClick={() => setListening(true)}>
      {listening ? 'Press a key…' : props.children}
    </button>
  )
}

export const Keys = ({ combo }: { combo: Combo }): ReactNode => <kbd>{comboLabel(combo)}</kbd>
