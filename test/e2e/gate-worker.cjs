// Probe: sees every key press, and holds them back while the flag is set. Runs its own event loop in a worker.
const { parentPort, workerData } = require('node:worker_threads')
const koffi = require('koffi')
const flag = new Int32Array(workerData)
const cf = koffi.load('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation')
const cg = koffi.load('/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices')
const Callback = koffi.proto('void *GateCallback(void *proxy, uint32 type, void *event, void *info)')
const field = cg.func('int64 CGEventGetIntegerValueField(void *e, uint32 f)')
const flags = cg.func('uint64 CGEventGetFlags(void *e)')
const enable = cg.func('void CGEventTapEnable(void *tap, bool on)')
let tap = null
const callback = koffi.register((_p, type, event) => {
  if (type === 0xfffffffe || type === 0xffffffff) { enable(tap, true); parentPort.postMessage({ note: 'tap was off' }); return event }
  const held = Atomics.load(flag, 0) === 1
  parentPort.postMessage({ code: Number(field(event, 9)), down: type === 10, flags: Number(flags(event)), held })
  return held ? null : event
}, koffi.pointer(Callback))
tap = cg.func('void *CGEventTapCreate(uint32 tap, uint32 place, uint32 options, uint64 mask, GateCallback *cb, void *info)')(1, 0, 0, (1 << 10) | (1 << 11), callback, null)
const mode = koffi.decode(cf.symbol('kCFRunLoopDefaultMode', 'void *'), 'void *')
const source = tap && cf.func('void *CFMachPortCreateRunLoopSource(void *a, void *port, long order)')(null, tap, 0)
if (tap) cf.func('void CFRunLoopAddSource(void *loop, void *source, void *mode)')(cf.func('void *CFRunLoopGetCurrent()')(), source, mode)
parentPort.postMessage({ note: tap ? 'tap ready' : 'tap refused' })
const spin = cf.func('int32 CFRunLoopRunInMode(void *mode, double seconds, bool one)')
const loop = () => { spin(mode, 0.05, false); if (Atomics.load(flag, 1) === 1) process.exit(); setImmediate(loop) }
if (tap) loop()
