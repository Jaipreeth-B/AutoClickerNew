import type { Combo } from '../shared/keys'

/** What the relay needs from a system where only a program's active window can be reached. */
export interface RelaySystem {
  /** While on, the user's keys are held back and only reported. */
  hold(on: boolean): void
  /** Makes this the active window of its program. False if that did not work. */
  focus(id: string): Promise<boolean>
  key(id: string, combo: Combo, down: boolean): void
  /** Replays one click or drag. */
  click(id: string, click: unknown): void
  sleep(ms: number): Promise<void>
}

type Entry = { reachedUser: boolean } & ({ kind: 'key'; combo: Combo; down: boolean } | { kind: 'click'; click: unknown })

/** Time for a program to take its input, or to settle after a switch. */
const SETTLE_MS = 12
/** Rather start between two key presses, but do not wait longer than this for one. */
const PATIENCE_MS = 120
const CHECK_MS = 5

/**
 * Brings what the user does in one window to other windows of the same program, by visiting them.
 *
 * During a round of visits the user's own keys are held back, since they would go to whichever window
 * is being visited. They join the list instead, and every window, the user's included, gets the whole
 * list in order. So all of them end up with the same text, whatever the typing speed.
 */
export class Relay {
  private entries: Entry[] = []
  private done = new Map<string, number>()
  private user: string | null = null
  private pressed = new Set<string>()
  private running = false

  constructor(
    private system: RelaySystem,
    private settleMs = SETTLE_MS
  ) {}

  get busy(): boolean {
    return this.running
  }

  /** `held` tells whether the key was held back, so that the user's window has not had it. */
  key(source: string, others: string[], combo: Combo, down: boolean, held: boolean): void {
    this.join(source, others)
    if (down) this.pressed.add(combo.key)
    else this.pressed.delete(combo.key)
    this.entries.push({ kind: 'key', combo, down, reachedUser: !held })
    void this.run()
  }

  click(source: string, others: string[], click: unknown): void {
    this.join(source, others)
    this.entries.push({ kind: 'click', click, reachedUser: true })
    void this.run()
  }

  /** Forgets what the other windows did not get yet. The user's own window still gets everything. */
  stop(): void {
    for (const w of this.done.keys()) if (w !== this.user) this.done.set(w, this.entries.length)
    this.pressed.clear()
  }

  private join(source: string, others: string[]): void {
    if (!this.running) this.user = source
    for (const w of [source, ...others]) if (!this.done.has(w)) this.done.set(w, this.entries.length)
  }

  private waiting(id: string): boolean {
    return this.entries.slice(this.done.get(id)).some((e) => id !== this.user || !e.reachedUser)
  }

  private async run(): Promise<void> {
    if (this.running) return
    this.running = true
    const user = this.user!
    const others = (): string[] => [...this.done.keys()].filter((w) => w !== user && this.waiting(w))
    try {
      while (others().length > 0) {
        for (let waited = 0; this.pressed.size > 0 && waited < PATIENCE_MS; waited += CHECK_MS) await this.system.sleep(CHECK_MS)
        this.system.hold(true)
        // Keys that were let through just before must reach the user's window first.
        await this.system.sleep(this.settleMs)
        for (const w of others()) {
          if (await this.system.focus(w)) {
            await this.system.sleep(this.settleMs)
            await this.deliver(w)
          } else this.done.set(w, this.entries.length)
        }
        await this.system.focus(user)
        await this.system.sleep(this.settleMs)
        // More keys may arrive while the last ones are being delivered.
        do await this.deliver(user)
        while (this.waiting(user))
        this.system.hold(false)
        await this.system.sleep(CHECK_MS)
        await this.deliver(user)
      }
    } finally {
      this.system.hold(false)
      this.running = false
      this.entries = []
      this.done.clear()
    }
  }

  private async deliver(id: string): Promise<void> {
    let sent = false
    for (let i = this.done.get(id) ?? this.entries.length; i < this.entries.length; i++) {
      this.done.set(id, i + 1)
      const e = this.entries[i]
      if (id === this.user && e.reachedUser) continue
      if (e.kind === 'key') this.system.key(id, e.combo, e.down)
      else {
        this.system.click(id, e.click)
        await this.system.sleep(this.settleMs)
      }
      sent = true
    }
    if (sent) await this.system.sleep(this.settleMs)
  }
}
