import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Worker } from 'node:worker_threads'
import electronPath from 'electron'
import koffi from 'koffi'
import { it } from 'vitest'
import { createBackend } from '../../src/main/native'
import { Relay } from '../../src/main/relay'
import { bringToFront } from '../../src/main/runner'
import { KEYS } from '../../src/shared/keys'

// Temporary: the relay on a real Mac, between four windows of one program.
it.runIf(process.platform === 'darwin')('probe', { timeout: 280_000 }, async () => {
  const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
  const out: string[] = []
  const b = createBackend()
  const ax = koffi.load('/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices')
  const cf = koffi.load('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation')
  koffi.struct('PT', { x: 'double', y: 'double' })
  const mk = cf.func('void *CFStringCreateWithCString(void *a, const char *t, uint32 e)')
  const [MAIN, FOCUSED, WINDOWS] = ['AXMain', 'AXFocusedWindow', 'AXWindows'].map((t) => mk(null, t, 0x08000100))
  const count = cf.func('long CFArrayGetCount(void *a)'), item = cf.func('void *CFArrayGetValueAtIndex(void *a, long i)')
  const yes = koffi.decode(cf.symbol('kCFBooleanTrue', 'void *'), 'void *')
  const mkApp = ax.func('void *AXUIElementCreateApplication(int32 pid)')
  const get = ax.func('int32 AXUIElementCopyAttributeValue(void *e, void *n, _Out_ void **v)'), set = ax.func('int32 AXUIElementSetAttributeValue(void *e, void *n, void *v)')
  const widOf = ax.func('int32 _AXUIElementGetWindow(void *e, _Out_ uint32 *id)')
  const mkey = ax.func('void *CGEventCreateKeyboardEvent(void *s, uint16 k, bool d)'), post = ax.func('void CGEventPostToPid(int32 pid, void *e)'), setFlags = ax.func('void CGEventSetFlags(void *e, uint64 f)')
  const mmouse = ax.func('void *CGEventCreateMouseEvent(void *s, uint32 t, PT at, uint32 b)'), field = ax.func('void CGEventSetIntegerValueField(void *e, uint32 f, int64 v)'), wloc = ax.func('void CGEventSetWindowLocation(void *e, PT at)')

  const shared = new SharedArrayBuffer(8); const flag = new Int32Array(shared)
  const gate = new Worker(resolve('test/e2e/gate-worker.cjs'), { workerData: shared })
  let onKey: (m: { code: number; down: boolean; held: boolean }) => void = () => {}
  let heldCount = 0
  gate.on('message', (m) => { if (m.note) out.push(m.note); else { if (m.held) heldCount++; onKey(m) } })
  gate.on('error', (e) => out.push(`gate error ${e}`))
  await sleep(1200)

  const run = async (label: string, ids: number[], at: { x: number; y: number }, read: () => string[]): Promise<void> => {
    let want = ''
    for (const [settle, tagged] of [[60, false], [100, false], [150, false]] as [number, boolean][]) {
    const pid = Number(b.program(String(ids[0]))); const app = mkApp(pid)
    const list = [null as unknown]; get(app, WINDOWS, list); const el: Record<string, unknown> = {}
    for (let i = 0; i < Number(count(list[0])); i++) { const e = item(list[0], i); const w = [0]; widOf(e, w); el[w[0]] = e }
    const focused = (): number => { const v = [null as unknown]; const w = [0]; if (get(app, FOCUSED, v) === 0 && v[0]) widOf(v[0], w); return w[0] }
    let missed = 0; const switches: number[] = []
    const relay = new Relay({
      hold: (on) => void Atomics.store(flag, 0, on ? 1 : 0),
      async focus(w) { const s = performance.now(); set(el[w], MAIN, yes); while (focused() !== Number(w)) { if (performance.now() - s > 400) { missed++; return false } await sleep(2) } switches.push(performance.now() - s); return true },
      key(w, combo, down) { const e = mkey(null, KEYS.find((k) => k.id === combo.key)!.mac, down); setFlags(e, 0); if (tagged) field(e, 51, Number(w)); post(pid, e) },
      click(w) { const r = b.clientRect(w)!; for (const t of [5, 1, 2]) { const e = mmouse(null, t, { x: r.x + at.x, y: r.y + at.y }, 0); if (t !== 5) field(e, 1, 1); for (const f of [51, 91, 92]) field(e, f, Number(w)); wloc(e, at); post(pid, e) } },
      sleep
    }, settle)
    const [mine, ...rest] = ids.map(String)
    await bringToFront(b, mine, new AbortController().signal); await sleep(300)
    const r = b.clientRect(mine)!; b.moveTo({ x: r.x + at.x, y: r.y + at.y }); await sleep(80); b.mouse('left', true); await sleep(40); b.mouse('left', false); await sleep(150)
    relay.click(mine, rest, null); await sleep(1500)
    onKey = (m) => { const k = KEYS.find((x) => x.mac === m.code); if (k) relay.key(mine, rest, { key: k.id, mods: [] }, m.down, m.held) }
    let before = read()
    for (const [period, hold] of [[200, 60], [110, 50]]) {
      const part = 'thequickbrownfox'; heldCount = 0; switches.length = 0; missed = 0
      for (const c of part) {
        const key = { key: `Key${c.toUpperCase()}`, mods: [] }
        b.key(key, true); setTimeout(() => b.key(key, false), hold); await sleep(period * (0.6 + Math.random() * 0.8))
      }
      want = part; const s = performance.now(); while (relay.busy && performance.now() - s < 5000) await sleep(5); const lag = performance.now() - s; await sleep(500)
      const now = read(); const got = now.map((t, i) => t.slice(before[i].length)); before = now
      out.push(`${label} settle ${settle}${tagged ? ' tagged' : ''} ${period} ms/key: right ${got.map((g) => g === want)} held ${heldCount} misses ${missed} switch avg ${(switches.reduce((x, y) => x + y, 0) / (switches.length || 1)).toFixed(0)} max ${Math.max(0, ...switches).toFixed(0)} lag ${lag.toFixed(0)} ms${got.every((g) => g === want) ? '' : ' GOT ' + JSON.stringify(got)}`)
    }
    onKey = () => {}
    }
  }

  const dir = mkdtempSync(join(tmpdir(), 'probe-')); const names = ['wa', 'wb', 'wc', 'wd']
  const windows = names.map((title, i) => ({ title, log: join(dir, `${title}.log`), x: 40 + i * 330, y: 80, width: 300, height: 260 }))
  const kid = spawn(electronPath as unknown as string, [resolve('test/e2e/target.cjs'), Buffer.from(JSON.stringify(windows)).toString('base64')], { stdio: 'ignore' })
  for (let i = 0; i < 40 && b.windows().filter((w) => names.includes(w.title)).length < 4; i++) await sleep(500)
  await sleep(1500)
  try {
    const ids = names.map((n) => Number(b.windows().find((w) => w.title === n)!.id))
    await run('browser-type', ids, { x: 100, y: 150 }, () => names.map((n) => readFileSync(join(dir, `${n}.log`), 'utf8').split('\n').filter((l) => l.startsWith('text ')).at(-1)?.slice(5) ?? ''))
  } catch (e) { out.push(`browser-type failed: ${(e as Error).stack}`) }
  kid.kill()

  try {
    names.forEach((n) => {
      writeFileSync(join(dir, `${n}.html`), `<title>${n}:</title><body style="margin:0"><textarea style="position:fixed;inset:0;width:100%;height:100%;font-size:20px" autocorrect="off" spellcheck="false" oninput="document.title='${n}:'+this.value"></textarea>`)
    })
    const safari = (): ReturnType<typeof b.windows> => b.windows().filter((w) => w.app === 'Safari')
    const axv = ax.func('void *AXValueCreate(uint32 type, PT *v)'); const [POS, SIZE] = ['AXPosition', 'AXSize'].map((t) => mk(null, t, 0x08000100))
    for (const [i, n] of names.entries()) {
      if (i > 0) { b.key({ key: 'KeyN', mods: ['ctrl'] }, true); b.key({ key: 'KeyN', mods: ['ctrl'] }, false); await sleep(1800) }
      execFileSync('open', ['-a', 'Safari', join(dir, `${n}.html`)], { timeout: 20_000 }); await sleep(i === 0 ? 6000 : 2500)
      const w = safari().find((x) => x.title.includes(`${n}:`)); if (!w) { out.push(`no window for ${n}: ${JSON.stringify(b.windows().map((x) => [x.app, x.title]))}`); continue }
      const app = mkApp(Number(b.program(w.id))); const l = [null as unknown]; get(app, WINDOWS, l)
      for (let k = 0; k < Number(count(l[0])); k++) { const e = item(l[0], k); const id = [0]; widOf(e, id); if (id[0] === Number(w.id)) { set(e, SIZE, axv(2, { x: 440, y: 420 })); set(e, POS, axv(1, { x: 20 + i * 460, y: 90 })) } }
      await sleep(500)
    }
    const all = safari(); out.push(`safari windows ${JSON.stringify(all.map((w) => [w.id, w.title, w.width, w.height, b.clientRect(w.id)!.x]))}`)
    const ids = names.map((n) => Number(all.find((w) => w.title.includes(`${n}:`))!.id))
    await run('SAFARI', ids, { x: 150, y: 300 }, () => ids.map((w) => b.title(String(w)).split(':')[1]?.trim() ?? ''))
  } catch (e) { out.push(`safari failed: ${(e as Error).message}`) }
  Atomics.store(flag, 0, 0); Atomics.store(flag, 1, 1)
  console.log(`PROBE\n${out.join('\n')}\nEND`)
})
