import { useEffect, useState, type ReactNode } from 'react'
import { MAX_NAME } from '../../shared/macros'
import type { AppState, MacroInfo, SharedResult } from '../../shared/types'
import { api, Switch } from './controls'

type Panel = { id: string; kind: 'share' | 'rename' | 'delete' | 'play' | 'edit' } | null

export function MacrosTab({ state, onEdit }: { state: AppState; onEdit: () => void }): ReactNode {
  const { macros, unsaved, settings } = state
  const [panel, setPanel] = useState<Panel>(null)
  const close = (): void => setPanel(null)

  const load = (id: string, kind: 'play' | 'edit'): void => {
    if (kind === 'play') return api.playMacro(id)
    api.openMacro(id)
    onEdit()
  }
  // Loading a macro replaces the current clicks, so ask first if those are not saved.
  const request = (id: string, kind: 'play' | 'edit'): void => {
    if (unsaved) setPanel({ id, kind })
    else load(id, kind)
  }

  const row = (m: MacroInfo): ReactNode => {
    const open = panel?.id === m.id ? panel.kind : null
    return (
      <li key={m.id} className={settings.openMacro === m.id ? 'now' : ''}>
        <div className="macro">
          <button type="button" className="primary" aria-label={`Start ${m.name}`} onClick={() => request(m.id, 'play')}>
            ▶ Start
          </button>
          <span className="what">
            <strong>{m.name}</strong>
            <small>{m.summary}</small>
          </span>
          <button type="button" onClick={() => setPanel(open === 'share' ? null : { id: m.id, kind: 'share' })}>
            Share
          </button>
          <button type="button" className="quiet" onClick={() => request(m.id, 'edit')}>
            Edit
          </button>
          <button type="button" className="quiet" onClick={() => setPanel({ id: m.id, kind: 'rename' })}>
            Rename
          </button>
          <button type="button" className="quiet" onClick={() => setPanel({ id: m.id, kind: 'delete' })}>
            Delete
          </button>
        </div>
        {open === 'share' && <SharePanel id={m.id} />}
        {open === 'rename' && (
          <NameForm
            initial={m.name}
            action="Rename"
            onCancel={close}
            onSubmit={(name) => {
              api.renameMacro(m.id, name)
              close()
            }}
          />
        )}
        {open === 'delete' && (
          <Confirm text={`Delete "${m.name}"? This cannot be undone.`} action="Delete macro" onCancel={close} onConfirm={() => (api.deleteMacro(m.id), close())} />
        )}
        {(open === 'play' || open === 'edit') && (
          <Confirm
            text="The clicks in the Clicker tab are not saved and will be replaced."
            action="Replace them"
            onCancel={close}
            onConfirm={() => (load(m.id, open), close())}
          />
        )}
      </li>
    )
  }

  return (
    <>
      <section className="card">
        <h2>My macros</h2>
        {macros.length === 0 ? (
          <div className="empty">
            <strong>No saved macros yet</strong>
            <p>Set up your clicks in the Clicker tab and press Save. They will be here every time you open AutoClicker.</p>
          </div>
        ) : (
          <ul className="macros">{macros.map(row)}</ul>
        )}
      </section>
      <AddShared />
    </>
  )
}

function Confirm(props: { text: string; action: string; onConfirm: () => void; onCancel: () => void }): ReactNode {
  return (
    <div className="panel">
      <span>{props.text}</span>
      <button type="button" className="danger" onClick={props.onConfirm}>
        {props.action}
      </button>
      <button type="button" onClick={props.onCancel}>
        Cancel
      </button>
    </div>
  )
}

export function NameForm(props: { initial?: string; action: string; onSubmit: (name: string) => void; onCancel?: () => void }): ReactNode {
  const [name, setName] = useState(props.initial ?? '')
  return (
    <form
      className="panel"
      onSubmit={(e) => {
        e.preventDefault()
        props.onSubmit(name)
        setName('')
      }}
    >
      <input type="text" aria-label="Macro name" placeholder="Name this macro" maxLength={MAX_NAME} value={name} onChange={(e) => setName(e.target.value)} />
      <button type="submit" className="primary" disabled={!name.trim()}>
        {props.action}
      </button>
      {props.onCancel && (
        <button type="button" onClick={props.onCancel}>
          Cancel
        </button>
      )}
    </form>
  )
}

function SharePanel({ id }: { id: string }): ReactNode {
  const [code, setCode] = useState('')
  const [copied, setCopied] = useState(false)
  useEffect(() => void api.shareCode(id).then((c) => setCode(c ?? '')), [id])
  return (
    <div className="panel share-code">
      <textarea readOnly rows={3} aria-label="Share code" value={code} onFocus={(e) => e.target.select()} />
      <button
        type="button"
        className="primary"
        onClick={() => {
          api.copyCode(id)
          setCopied(true)
        }}
      >
        {copied ? 'Copied' : 'Copy code'}
      </button>
      <button type="button" onClick={() => api.exportMacro(id)}>
        Save as file
      </button>
      <small>Anyone with AutoClicker can add this code and see its steps, so don't share a macro that types a password.</small>
    </div>
  )
}

function AddShared(): ReactNode {
  const [code, setCode] = useState('')
  const [result, setResult] = useState<SharedResult>(null)
  const [fit, setFit] = useState(true)
  const reset = (): void => {
    setCode('')
    setResult(null)
    setFit(true)
  }

  return (
    <section className="card">
      <h2>Add a shared macro</h2>
      {result && 'preview' in result ? (
        <>
          <div>
            <strong>{result.preview.name}</strong>
            <small>{result.preview.summary}</small>
          </div>
          {result.preview.steps.length > 0 && (
            <ol className="preview">
              {result.preview.steps.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          )}
          {result.preview.pressesKeys && <p className="warn">This macro presses keys. Check the steps above, and only add it if you trust who sent it.</p>}
          {result.preview.otherScreen && (
            <Switch
              checked={fit}
              label="Fit the positions to my screen"
              hint={`Made on a ${result.preview.otherScreen.from} screen, and yours is ${result.preview.otherScreen.to}. Check the spots before you start it.`}
              onChange={setFit}
            />
          )}
          <div className="toolbar">
            <button
              type="button"
              className="primary"
              onClick={() => {
                api.addShared(result.code, fit)
                reset()
              }}
            >
              Add to My macros
            </button>
            <button type="button" onClick={reset}>
              Cancel
            </button>
          </div>
        </>
      ) : (
        <>
          <p>Paste a code or open a file someone sent you. You will see what it does before it is added.</p>
          <textarea rows={3} aria-label="Paste a macro code" placeholder="ACM1.…" value={code} onChange={(e) => setCode(e.target.value)} />
          {result && 'error' in result && <p className="error">{result.error}</p>}
          <div className="toolbar">
            <button type="button" className="primary" disabled={!code.trim()} onClick={() => void api.readShared(code).then(setResult)}>
              Check code
            </button>
            <button type="button" onClick={() => void api.openShared().then((r) => r && setResult(r))}>
              Open a file
            </button>
          </div>
        </>
      )}
    </section>
  )
}
