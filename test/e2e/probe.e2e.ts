import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import electronPath from 'electron'
import koffi from 'koffi'
import { it } from 'vitest'
import { createBackend } from '../../src/main/native'
import { bringToFront } from '../../src/main/runner'

// Temporary: which way of reaching a second window of the SAME program is reliable on a Mac, and how fast?
it.runIf(process.platform === 'darwin')('probe', { timeout: 170_000 }, async () => {
  const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
  const dir = mkdtempSync(join(tmpdir(), 'probe-'))
  const names = ['mine', 'two', 'three']
  const windows = names.map((title, i) => ({ title, log: join(dir, `${title}.log`), x: 40 + i * 330, y: 80, width: 300, height: 260 }))
  const kid = spawn(electronPath as unknown as string, [resolve('test/e2e/target.cjs'), Buffer.from(JSON.stringify(windows)).toString('base64')], { stdio: 'ignore' })
  await sleep(6000)
  const b = createBackend()
  const id = Object.fromEntries(names.map((n) => [n, Number(b.windows().find((w) => w.title === n)!.id)]))
  const pid = Number(b.program(String(id.mine)))
  const read = (t: string): string[] => readFileSync(join(dir, `${t}.log`), 'utf8').split('\n').filter((l) => /^(click|key|text)/.test(l))
  let marks = names.map(() => 0)
  const fresh = (): string => { const r = names.map((n, i) => read(n).slice(marks[i])); marks = names.map((n) => read(n).length); return JSON.stringify(r) }
  const out: string[] = []

  const cf = koffi.load('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation')
  const ax = koffi.load('/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices')
  const sky = koffi.load('/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight')
  koffi.struct('PSN', { hi: 'uint32', lo: 'uint32' }); koffi.struct('PT', { x: 'double', y: 'double' })
  const mk = cf.func('void *CFStringCreateWithCString(void *a, const char *t, uint32 e)')
  const S = (t: string): unknown => mk(null, t, 0x08000100)
  const count = cf.func('long CFArrayGetCount(void *a)'), item = cf.func('void *CFArrayGetValueAtIndex(void *a, long i)')
  const yes = koffi.decode(cf.symbol('kCFBooleanTrue', 'void *'), 'void *')
  const appRef = ax.func('void *AXUIElementCreateApplication(int32 pid)')(pid)
  const get = ax.func('int32 AXUIElementCopyAttributeValue(void *e, void *n, _Out_ void **v)')
  const set = ax.func('int32 AXUIElementSetAttributeValue(void *e, void *n, void *v)')
  const act = ax.func('int32 AXUIElementPerformAction(void *e, void *n)')
  const widOf = ax.func('int32 _AXUIElementGetWindow(void *e, _Out_ uint32 *id)')
  const [MAIN, FOCUSED, WINDOWS, RAISE] = ['AXMain', 'AXFocusedWindow', 'AXWindows', 'AXRaise'].map(S)
  const el: Record<number, unknown> = {}
  const list = [null as unknown]; get(appRef, WINDOWS, list)
  for (let i = 0; i < Number(count(list[0])); i++) { const e = item(list[0], i); const w = [0]; widOf(e, w); el[w[0]] = e }
  const focused = (): number => { const v = [null as unknown]; const w = [0]; if (get(appRef, FOCUSED, v) === 0 && v[0]) widOf(v[0], w); return w[0] }
  const until = async (w: number, ms = 400): Promise<number> => { const s = performance.now(); while (focused() !== w) { if (performance.now() - s > ms) return -1; await sleep(2) } return performance.now() - s }
  const psnOf = ax.func('int32 GetProcessForPID(int32 pid, _Out_ PSN *p)'), rec = sky.func('int32 SLPSPostEventRecordTo(PSN *p, uint8 *b)')
  const record = (w: number): void => { const p = {}; psnOf(pid, p); for (const k of [1, 2]) { const r = Buffer.alloc(0xf8); r[4] = 0xf8; r[8] = k; r[0x3a] = 0x10; r.fill(0xff, 0x20, 0x30); r.writeUInt32LE(w, 0x3c); rec(p, r) } }
  const mkey = ax.func('void *CGEventCreateKeyboardEvent(void *s, uint16 k, bool d)'), post = ax.func('void CGEventPostToPid(int32 pid, void *e)')
  const mmouse = ax.func('void *CGEventCreateMouseEvent(void *s, uint32 t, PT at, uint32 b)'), field = ax.func('void CGEventSetIntegerValueField(void *e, uint32 f, int64 v)'), wloc = ax.func('void CGEventSetWindowLocation(void *e, PT at)')
  const key = (): void => { for (const d of [true, false]) post(pid, mkey(null, 40, d)) }
  const click = (w: number, x: number, y: number): void => { const r = b.clientRect(String(w))!; for (const t of [5, 1, 2]) { const e = mmouse(null, t, { x: r.x + x, y: r.y + y }, 0); if (t !== 5) field(e, 1, 1); for (const f of [51, 91, 92]) field(e, f, w); wloc(e, { x, y }); post(pid, e) } }

  const ways: Record<string, (w: number) => void> = {
    main: (w) => void set(el[w], MAIN, yes),
    focusedWindow: (w) => void set(appRef, FOCUSED, el[w]),
    'main+raise': (w) => { set(el[w], MAIN, yes); act(el[w], RAISE) },
    record: (w) => record(w),
    'record+main': (w) => { record(w); set(el[w], MAIN, yes) }
  }
  for (const [name, go] of Object.entries(ways)) for (const settle of [0, 12]) {
    await bringToFront(b, String(id.mine), new AbortController().signal); await sleep(300); fresh()
    const times: number[] = []; const began = performance.now()
    for (let round = 0; round < 5; round++) {
      for (const w of [id.two, id.three]) { go(w); times.push(await until(w)); await sleep(settle); key(); await sleep(settle) }
      go(id.mine); times.push(await until(id.mine)); await sleep(settle)
    }
    const total = performance.now() - began; await sleep(400)
    b.key({ key: 'KeyR', mods: [] }, true); b.key({ key: 'KeyR', mods: [] }, false); await sleep(200)
    out.push(`${name} settle ${settle}: keys(mine,two,three) want 0,5,5 + real R in mine: ${JSON.stringify(JSON.parse(fresh()).map((l: string[]) => [l.filter((x) => x === 'key KeyK').length, l.filter((x) => x === 'key KeyR').length]))} switch ms ${times.map((t) => t.toFixed(0)).join(' ')} total ${total.toFixed(0)}`)
    go(id.two); await until(id.two); await sleep(settle); click(id.two, 100, 150); await sleep(40); key(); await sleep(40); go(id.mine); await until(id.mine); await sleep(300)
    out.push(`   click in a text box, then key: ${fresh()}`)
  }
  kid.kill(); console.log(`PROBE\n${out.join('\n')}\nEND`)
})
