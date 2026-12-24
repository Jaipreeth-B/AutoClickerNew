import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import electronPath from 'electron'
import koffi from 'koffi'
import { it } from 'vitest'
import { createBackend } from '../../src/main/native'
import { bringToFront } from '../../src/main/runner'

const win = process.platform === 'win32'
it.runIf(process.platform !== 'linux')('probe', { timeout: 120_000 }, async () => {
  const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
  const dir = mkdtempSync(join(tmpdir(), 'probe-'))
  const windows = ['mine', 'other'].map((title, i) => ({ title, log: join(dir, `${title}.log`), x: 40 + i * 340, y: 80, width: 300, height: 260 }))
  const kid = spawn(electronPath as unknown as string, [resolve('test/e2e/target.cjs'), Buffer.from(JSON.stringify(windows)).toString('base64')], { stdio: 'ignore' })
  await sleep(6000)
  const b = createBackend()
  const id = (t: string): string => b.windows().find((w) => w.title === t)!.id
  const [mine, other] = [id('mine'), id('other')]
  const read = (t: string): string[] => readFileSync(join(dir, `${t}.log`), 'utf8').split('\n').filter(Boolean)
  const out: string[] = []
  let marks = [0, 0]
  const report = (what: string): void => {
    out.push(`${what} | mine ${JSON.stringify(read('mine').slice(marks[0]))} other ${JSON.stringify(read('other').slice(marks[1]))} front ${b.activeWindow() === mine ? 'mine' : b.activeWindow() === other ? 'other' : b.activeWindow()}`)
    marks = [read('mine').length, read('other').length]
  }
  const front = async (): Promise<void> => { await bringToFront(b, mine, new AbortController().signal); await sleep(150) }
  const real = async (key: string): Promise<void> => { b.key({ key, mods: [] }, true); await sleep(30); b.key({ key, mods: [] }, false); await sleep(200) }
  const click = async (w: string): Promise<void> => { const r = b.clientRect(w)!; b.moveTo({ x: r.x + 50, y: r.y + 60 }); await sleep(80); b.mouse('left', true); await sleep(40); b.mouse('left', false); await sleep(250) }
  const send = (w: string): void => { b.sendKey(w, { key: 'KeyK', mods: [] }, true); b.sendKey(w, { key: 'KeyK', mods: [] }, false) }

  await click(other); await front(); await click(mine); report('real clicks')
  b.sendMouse(other, { type: 'down', x: 90, y: 90, button: 'left' }); b.sendMouse(other, { type: 'up', x: 90, y: 90, button: 'left' }); await sleep(700); report('sent click to other')
  await real('KeyR'); report('then real R')

  type V = [string, () => void | Promise<void>]
  const variants: V[] = [['plain key', () => send(other)]]
  if (win) {
    const u = koffi.load('user32.dll')
    const post = u.func('bool __stdcall PostMessageW(intptr_t h, uint32 m, uintptr_t w, intptr_t l)')
    const send2 = u.func('intptr_t __stdcall SendMessageW(intptr_t h, uint32 m, uintptr_t w, intptr_t l)')
    const [M, O] = [Number(mine), Number(other)]
    const [ACTIVATE, SETFOCUS, KILLFOCUS, NCACTIVATE] = [6, 7, 8, 0x86]
    variants.push(
      ['activate', () => { post(O, ACTIVATE, 1, 0); send(other); post(O, ACTIVATE, 0, 0); post(M, ACTIVATE, 1, 0) }],
      ['focus', () => { post(O, SETFOCUS, 0, 0); send(other); post(O, KILLFOCUS, 0, 0); post(M, SETFOCUS, 0, 0) }],
      ['activate+focus', () => { post(O, ACTIVATE, 1, 0); post(O, SETFOCUS, 0, 0); send(other); post(O, KILLFOCUS, 0, 0); post(O, ACTIVATE, 0, 0); post(M, ACTIVATE, 1, 0); post(M, SETFOCUS, 0, 0) }],
      ['deactivate mine, activate+focus', () => { post(M, KILLFOCUS, 0, 0); post(M, ACTIVATE, 0, 0); post(O, ACTIVATE, 1, 0); post(O, SETFOCUS, 0, 0); send(other); post(O, KILLFOCUS, 0, 0); post(O, ACTIVATE, 0, 0); post(M, ACTIVATE, 1, 0); post(M, SETFOCUS, 0, 0) }],
      ['sent, not posted', () => { send2(O, NCACTIVATE, 1, 0); send2(O, ACTIVATE, 1, 0); send2(O, SETFOCUS, 0, 0); send(other) }]
    )
  } else {
    const cg = koffi.load('/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices')
    const sky = koffi.load('/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight')
    koffi.struct('PSN', { hi: 'uint32', lo: 'uint32' })
    const make = cg.func('void *CGEventCreateKeyboardEvent(void *s, uint16 k, bool d)')
    const field = cg.func('void CGEventSetIntegerValueField(void *e, uint32 f, int64 v)')
    const postPid = cg.func('void CGEventPostToPid(int32 pid, void *e)')
    const skyPost = sky.func('void SLEventPostToPid(int32 pid, void *e)')
    const psnOf = cg.func('int32 GetProcessForPID(int32 pid, _Out_ PSN *psn)')
    const record = sky.func('int32 SLPSPostEventRecordTo(PSN *psn, uint8 *bytes)')
    const pid = Number(b.program(mine)), [M, O] = [Number(mine), Number(other)]
    const key = (wid: number | null, how = postPid): void => { for (const d of [true, false]) { const e = make(null, 40, d); if (wid !== null) field(e, 51, wid); how(pid, e) } }
    const rec = (wid: number, kind: number, on = 1): void => {
      const psn = {}; psnOf(pid, psn); const r = Buffer.alloc(0xf8); r[4] = 0xf8
      if (kind === 0x0d) { r[8] = 0x0d; r[0x8a] = on } else { r[8] = kind; r[0x3a] = 0x10; r.fill(0xff, 0x20, 0x30) }
      r.writeUInt32LE(wid, 0x3c); record(psn, r)
    }
    variants.push(
      ['window field', () => key(O)],
      ['window field, sky', () => key(O, skyPost)],
      ['make key 1,2', () => { rec(O, 1); rec(O, 2); key(O); rec(M, 1); rec(M, 2) }],
      ['focus record', () => { rec(M, 0x0d, 2); rec(O, 0x0d, 1); key(O); rec(O, 0x0d, 2); rec(M, 0x0d, 1) }],
      ['make key, waits', async () => { rec(O, 1); rec(O, 2); await sleep(40); key(null); await sleep(40); rec(M, 1); rec(M, 2) }],
      ['focus record, waits', async () => { rec(M, 0x0d, 2); rec(O, 0x0d, 1); await sleep(40); key(null); await sleep(40); rec(O, 0x0d, 2); rec(M, 0x0d, 1) }]
    )
  }
  for (const [name, f] of variants) {
    for (const round of [1, 2]) {
      await front()
      report(`-- ${name} #${round} start`)
      try { await f() } catch (e) { out.push(String(e)) }
      await sleep(300)
      report(`${name} #${round}`)
      await real('KeyR')
      report('   then real R')
    }
  }
  kid.kill()
  console.log(`PROBE\n${out.join('\n')}\nEND`)
})
