import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { cleanName, fitToScreen, sameSize, sanitizeMacro, settingsFor, withoutTitles } from '../shared/macros'
import { describeStep, summarize } from '../shared/summary'
import type { Macro, MacroInfo, Rect, SharedResult } from '../shared/types'
import { decode, encode } from './codec'

/** Writes beside the file first, so a crash halfway cannot damage what is already saved. */
export function writeSafely(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(`${file}.tmp`, text)
  renameSync(`${file}.tmp`, file)
}

const readMacro = (code: string): Omit<Macro, 'id'> => {
  const macro = sanitizeMacro(decode('macro', code))
  if (!macro) throw new Error('This macro is empty.')
  return macro
}

export function previewShared(code: string, screen: Rect): SharedResult {
  try {
    const { name, content, screen: from } = readMacro(code)
    const size = (r: Rect): string => `${r.width} × ${r.height}`
    return {
      code,
      preview: {
        name,
        summary: summarize(settingsFor(content), 0),
        steps: content.mode === 'sequence' ? content.steps.map(describeStep) : [],
        pressesKeys: content.mode === 'sequence' && content.steps.some((s) => s.kind === 'key'),
        otherScreen: sameSize(from, screen) ? null : { from: size(from), to: size(screen) }
      }
    }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

/** The user's saved macros, kept in one encrypted file. */
export class MacroLibrary {
  macros: Macro[] = []
  /** Where an unreadable file was moved, so that saving cannot overwrite it. */
  damagedCopy: string | null = null

  constructor(private file: string) {
    if (!existsSync(file)) return
    try {
      const saved = decode('library', readFileSync(file, 'utf8')) as { id: string }[]
      this.macros = saved.flatMap((m) => {
        const macro = sanitizeMacro(m)
        return macro ? [{ id: m.id, ...macro }] : []
      })
    } catch {
      this.damagedCopy = `${file}.damaged-${Date.now()}`
      renameSync(file, this.damagedCopy)
    }
  }

  list(): MacroInfo[] {
    return this.macros.map(({ id, name, content }) => ({ id, name, summary: summarize(settingsFor(content), 0) }))
  }

  find(id: string): Macro | undefined {
    return this.macros.find((m) => m.id === id)
  }

  add(input: Omit<Macro, 'id'>): Macro {
    const macro = sanitizeMacro(input)
    if (!macro) throw new Error('There is nothing to save yet. Add a spot first.')
    const added = { ...macro, id: randomUUID(), name: this.freeName(macro.name) }
    this.write([...this.macros, added])
    return added
  }

  update(id: string, patch: Partial<Omit<Macro, 'id'>>): void {
    const macro = this.find(id)
    const next = macro && sanitizeMacro({ ...macro, ...patch })
    if (!next) throw new Error('There is nothing to save. Add a spot first.')
    this.write(this.macros.map((m) => (m.id === id ? { ...next, id, name: this.freeName(next.name, id) } : m)))
  }

  remove(id: string): void {
    this.write(this.macros.filter((m) => m.id !== id))
  }

  share(id: string): string | null {
    const macro = this.find(id)
    return macro ? encode('macro', { name: macro.name, content: withoutTitles(macro.content), screen: macro.screen }) : null
  }

  /** Adds a shared macro, moved to match `screen` unless that is null. */
  addShared(code: string, screen: Rect | null): Macro {
    const macro = readMacro(code)
    if (macro.content.mode === 'sequence') macro.content.steps = macro.content.steps.map((s) => ({ ...s, id: randomUUID() }))
    return this.add(screen ? { ...macro, content: fitToScreen(macro.content, macro.screen, screen), screen } : macro)
  }

  private freeName(wanted: string, ownId?: string): string {
    const base = cleanName(wanted)
    const taken = new Set(this.macros.filter((m) => m.id !== ownId).map((m) => m.name))
    let name = base
    for (let n = 2; taken.has(name); n++) name = `${base} (${n})`
    return name
  }

  private write(macros: Macro[]): void {
    writeSafely(this.file, encode('library', macros))
    this.macros = macros
  }
}
