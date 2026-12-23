import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import electronPath from 'electron'
import koffi from 'koffi'
import { expect, it } from 'vitest'
import { createBackend } from '../../src/main/native'

it.runIf(process.platform === 'darwin')('probe', { timeout: 90_000 }, async () => {
  const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
  const dir = mkdtempSync(join(tmpdir(), 'probe-'))
  const start = (name: string, x: number, first: string) =>
    spawn(electronPath as unknown as string, [resolve('test/e2e/target.cjs'), name, join(dir, `${name}.log`), `${x}`, '60', '360', '300'], { stdio: 'ignore', env: { ...process.env, FIRST_MOUSE: first } })
  const kids = [start('front', 20, ''), start('plain', 420, ''), start('first', 820, '1')]
  await sleep(7000)
  const backend = createBackend()
  const list = backend.windows()
  const id = (n: string): string => list.find((w) => w.title === n)!.id
  const log = (n: string): string[] => readFileSync(join(dir, `${n}.log`), 'utf8').split('\n').filter(Boolean)

  const cg = koffi.load('/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices')
  const objc = koffi.load('/usr/lib/libobjc.A.dylib')
  koffi.load('/System/Library/Frameworks/AppKit.framework/AppKit')
  const sky = koffi.load('/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight')
  koffi.struct('P', { x: 'double', y: 'double' })
  koffi.struct('PSN', { hi: 'uint32', lo: 'uint32' })
  const out: string[] = []
  const attempt = <T>(what: string, f: () => T): T | null => {
    try {
      return f()
    } catch (e) {
      out.push(`${what}: ${(e as Error).message}`)
      return null
    }
  }
  const make = cg.func('void *CGEventCreateMouseEvent(void *s, uint32 type, P at, uint32 button)')
  const field = cg.func('void CGEventSetIntegerValueField(void *e, uint32 f, int64 v)')
  const setLocation = cg.func('void CGEventSetLocation(void *e, P at)')
  const postPid = cg.func('void CGEventPostToPid(int32 pid, void *e)')
  const windowLocation = attempt('CGEventSetWindowLocation', () => cg.func('void CGEventSetWindowLocation(void *e, P at)'))
  const skyPost = attempt('SLEventPostToPid', () => sky.func('void SLEventPostToPid(int32 pid, void *e)'))
  const getPsn = attempt('GetProcessForPID', () => cg.func('int32 GetProcessForPID(int32 pid, _Out_ PSN *psn)'))
  const record = attempt('SLPSPostEventRecordTo', () => sky.func('int32 SLPSPostEventRecordTo(PSN *psn, uint8 *bytes)'))
  const cls = objc.func('void *objc_getClass(const char *n)')
  const sel = objc.func('void *sel_registerName(const char *n)')
  const nsMouse = objc.func('void *objc_msgSend(void *c, void *s, ulong type, P at, ulong flags, double time, long window, void *ctx, long number, long clicks, float pressure)')
  const nsGet = objc.func('void *objc_msgSend(void *o, void *s)')

  const pids: Record<string, number> = { front: kids[0].pid!, plain: kids[1].pid!, first: kids[2].pid! }
  const key = (pid: number, wid: number, kinds: number[]): void => {
    const psn = {} as { hi: number; lo: number }
    getPsn!(pid, psn)
    for (const kind of kinds) {
      const b = Buffer.alloc(0xf8)
      b[4] = 0xf8
      if (kind === 0x0d) { b[8] = 0x0d; b[0x8a] = 1 } else { b[8] = kind; b[0x3a] = 0x10; b.fill(0xff, 0x20, 0x30) }
      b.writeUInt32LE(wid, 0x3c)
      record!(psn, b)
    }
  }
  type V = { f51?: 1; loc?: 1; sub?: 1; ns?: 1; sky?: 1; key?: number[] }
  const variants: V[] = [{}, { f51: 1 }, { f51: 1, loc: 1 }, { f51: 1, loc: 1, sub: 1 }, { ns: 1 }, { ns: 1, loc: 1 }, { ns: 1, loc: 1, sub: 1, sky: 1 }, { f51: 1, loc: 1, key: [1, 2] }, { f51: 1, loc: 1, key: [0x0d] }, { ns: 1, loc: 1, sky: 1, key: [0x0d] }]
  for (const name of ['first', 'plain']) {
    const wid = Number(id(name))
    for (const [i, v] of variants.entries()) {
      backend.activate(id('front'))
      await sleep(350)
      const r = backend.clientRect(id(name))!
      const before = log(name).length
      const local = { x: 20 + i * 25, y: 100 }
      attempt(`variant ${i}`, () => {
        if (v.key) key(pids[name], wid, v.key)
        for (const type of [5, 1, 2]) {
          const at = { x: r.x + local.x, y: r.y + local.y }
          const e = v.ns
            ? nsGet(nsMouse(cls('NSEvent'), sel('mouseEventWithType:location:modifierFlags:timestamp:windowNumber:context:eventNumber:clickCount:pressure:'), type, { x: local.x, y: r.height - local.y }, 0, 0, wid, null, 0, type === 5 ? 0 : 1, 1), sel('CGEvent'))
            : make(null, type, at, 0)
          setLocation(e, at)
          if (type !== 5) field(e, 1, 1)
          field(e, 91, wid)
          field(e, 92, wid)
          if (v.f51) field(e, 51, wid)
          if (v.sub) field(e, 7, 3)
          if (v.loc) windowLocation!(e, local)
          ;(v.sky ? skyPost! : postPid)(pids[name], e)
        }
      })
      await sleep(350)
      out.push(`${name} #${i} ${JSON.stringify(v)} -> ${JSON.stringify(log(name).slice(before))} front still active: ${backend.activeWindow() === id('front')}`)
    }
  }
  for (const k of kids) k.kill()
  console.log(`PROBE\n${out.join('\n')}`)
  expect(out.length).toBeGreaterThan(0)
})
