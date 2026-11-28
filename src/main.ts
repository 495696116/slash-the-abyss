import './style.css'
import { fullstack } from './deployment'
import { Combat } from './combat'
import { scanWalkableGrid, pillars, shoreline } from './arena'
import { cameraPresets, View } from './view'
import { UI } from './ui'
import { Sound } from './sound'
import { copy, type Input, type Replay, type Soul, type Stage, type Verdict, type World } from './types'
import { localJudge, localSoul } from '../shared/rules.mjs'

let canvas = document.querySelector<HTMLCanvasElement>('#world')!
const combat = new Combat(),
  sound = new Sound()
let view: View | null = null,
  flat: CanvasRenderingContext2D | null = null
try {
  if (
    window.WebGL2RenderingContext &&
    canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' })
  )
    view = new View(canvas)
} catch {
  /* The same simulation can be played on a two-dimensional surface. */
}
if (!view) {
  const next = canvas.cloneNode(false) as HTMLCanvasElement
  canvas.replaceWith(next)
  canvas = next
  flat = canvas.getContext('2d')
}
const held = new Set<string>(),
  touch = new Set<string>()
let edges: Input = {},
  lastInput: Input = {},
  aim: { aimX?: number; aimZ?: number } = {}
let mouseDown = -1,
  charged = false,
  mouseGuard = false,
  manual = false,
  snap = true,
  epoch = 0,
  judgeKey = '',
  forgeSequence = 0
let lastTs = 0,
  acc = 0,
  playedTime = 0,
  samples: number[] = [],
  sampleFrame = 0,
  frameStats = { fps: 0, medianMs: 0, p95Ms: 0, maxMs: 0, samples: 0 }
function clearInput() {
  held.clear()
  touch.clear()
  edges = {}
  mouseDown = -1
  charged = false
  mouseGuard = false
  aim = {}
}
function oracle<T>(route: string, payload: unknown, fallback: T, budget: number): Promise<T> {
  if (!fullstack) return Promise.resolve(fallback)
  return (async () => {
    const abort = new AbortController(),
      timer = window.setTimeout(() => abort.abort(), budget)
    try {
      const res = await fetch('/api/' + route, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: abort.signal
      })
      if (!res.ok) return fallback
      const data = await res.json()
      return data?.source === 'local' || data?.source === 'modelscope' ? data : fallback
    } catch {
      return fallback
    } finally {
      window.clearTimeout(timer)
    }
  })()
}
function submit(input: Input) {
  lastInput = input
  combat.advance(1, input)
  updateUI()
}
async function judge() {
  const s = combat.state
  if (!['interlude', 'ending', 'victory'].includes(s.phase) || s.lastVerdict) return
  const id = epoch + '/' + s.stage + '/' + s.history.length + '/' + s.stageTick
  if (judgeKey === id) return
  judgeKey = id
  const stage = s.stage,
    version = epoch,
    payload = {
      stage,
      stats: copy(s.stats),
      history: copy(s.history.slice(0, stage - 1)),
      mind: copy(s.ai.mind)
    }
  const verdict = await oracle<Verdict>('master-judge', payload, localJudge(payload), 2750)
  if (
    epoch === version &&
    combat.state.stage === stage &&
    ['interlude', 'ending', 'victory'].includes(combat.state.phase)
  )
    submit({ command: 'judge', verdict })
}
async function forge(intent: string) {
  const s = combat.state
  if (s.phase !== 'interlude') return
  const version = epoch,
    seq = ++forgeSequence,
    stage = s.stage
  ui.setCraft(true)
  const soul = await oracle<Soul>('forge-soul', { intent }, localSoul(intent), 790)
  if (version !== epoch || seq !== forgeSequence || s.stage !== stage || s.phase !== 'interlude') return
  submit({ command: 'forge', soul })
  ui.setCraft(false)
}
function start() {
  sound.unlock()
  clearInput()
  if (combat.state.phase === 'title') {
    manual = false
    submit({ command: 'start' })
    snap = true
  }
}
function newRun() {
  epoch++
  judgeKey = ''
  forgeSequence++
  clearInput()
  ui.invalidate()
  view?.cameraPreset('auto')
  view?.effects.clear()
  const seed = crypto.getRandomValues(new Uint32Array(1))[0]
  const initial = new Combat(seed).state
  combat.reset({ seed, stage: 1, initialState: initial })
  manual = false
  snap = true
  start()
}
const ui = new UI({
  start,
  command: (c) => {
    sound.unlock()
    clearInput()
    if (c === 'trial' || c === 'retry') {
      judgeKey = ''
      epoch++
    }
    submit({ command: c })
    snap = true
  },
  forge,
  mute: () => sound.toggle(),
  muted: () => sound.muted,
  replay: newRun,
  camera: (id) => view?.cameraPreset(id),
  hold: (act, down) => {
    sound.unlock()
    if (down) {
      touch.add(act)
      if (['light', 'heavy', 'dodge', 'q', 'e'].includes(act)) edges = { ...edges, [act]: true }
    } else touch.delete(act)
  }
})
function updateUI() {
  const s = combat.state
  ui.draw(s)
  ui.drawProbe(s, frameStats, lastInput)
  void judge()
}
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && !e.repeat) {
    if (ui.paused) return
    ui.help()
    clearInput()
    return
  }
  const target = e.target as HTMLElement
  if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return
  if (e.code === 'F3') {
    e.preventDefault()
    if (!e.repeat) {
      ui.debug = !ui.debug
      updateUI()
    }
    return
  }
  if (e.code === 'KeyM') {
    if (!e.repeat) {
      sound.toggle()
      ui.soundIcon()
    }
    return
  }
  if (ui.paused) return
  if (combat.state.phase === 'title' && e.code === 'Enter' && !e.repeat) {
    e.preventDefault()
    start()
    return
  }
  const allowed = [
    'KeyW',
    'KeyA',
    'KeyS',
    'KeyD',
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
    'KeyJ',
    'KeyU',
    'KeyK',
    'Space',
    'ShiftLeft',
    'ShiftRight',
    'KeyQ',
    'KeyE'
  ]
  if (!allowed.includes(e.code) || combat.state.phase !== 'battle') return
  e.preventDefault()
  sound.unlock()
  held.add(e.code)
  if (e.repeat) return
  if (e.code === 'KeyJ') edges.light = true
  if (e.code === 'KeyU') edges.heavy = true
  if (['Space', 'ShiftLeft', 'ShiftRight'].includes(e.code)) edges.dodge = true
  if (e.code === 'KeyQ') edges.q = true
  if (e.code === 'KeyE') edges.e = true
})
window.addEventListener('keyup', (e) => held.delete(e.code))
window.addEventListener('blur', clearInput)
document.addEventListener('visibilitychange', () => {
  lastTs = 0
  acc = 0
  clearInput()
})
canvas.addEventListener('contextmenu', (e) => e.preventDefault())
canvas.addEventListener('pointerdown', (e) => {
  if (combat.state.phase !== 'battle' || ui.paused) return
  sound.unlock()
  aim = view?.aim(e.clientX, e.clientY) || {}
  canvas.setPointerCapture(e.pointerId)
  if (e.button === 2) {
    mouseGuard = true
    e.preventDefault()
    return
  }
  if (e.button === 0) {
    mouseDown = performance.now()
    charged = false
    if (combat.state.enemies.some((a) => a.parryWindow > 0)) {
      edges.light = true
      charged = true
    }
  }
})
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse' && combat.state.phase === 'battle')
    aim = view?.aim(e.clientX, e.clientY) || {}
})
canvas.addEventListener('pointerup', (e) => {
  if (e.button === 2) mouseGuard = false
  if (e.button === 0 && mouseDown >= 0) {
    if (!charged) {
      if (performance.now() - mouseDown >= 300) edges.heavy = true
      else edges.light = true
    }
    mouseDown = -1
    charged = false
  }
})
canvas.addEventListener('pointercancel', clearInput)
function input(): Input {
  if (mouseDown >= 0 && !charged && performance.now() - mouseDown >= 300) {
    edges.heavy = true
    charged = true
  }
  const any = (...keys: string[]) => keys.some((k) => held.has(k) || touch.has(k))
  const x = Number(any('KeyD', 'ArrowRight', 'right')) - Number(any('KeyA', 'ArrowLeft', 'left')),
    z = Number(any('KeyS', 'ArrowDown', 'down')) - Number(any('KeyW', 'ArrowUp', 'up'))
  const i = {
    ...edges,
    ...(x ? { x } : {}),
    ...(z ? { z } : {}),
    ...(mouseGuard || any('KeyK', 'guard') ? { guard: true } : {})
  }
  if (i.light || i.heavy || i.guard) Object.assign(i, aim)
  edges = {}
  return i
}
function flatDraw(s: World) {
  if (!flat) return
  const c = flat,
    w = (canvas.width = canvas.clientWidth),
    h = (canvas.height = canvas.clientHeight),
    u = Math.min(w / 23, h / 19)
  c.fillStyle = '#272836'
  c.fillRect(0, 0, w, h)
  c.save()
  c.translate(w / 2, h * 0.53)
  c.scale(u, u)
  c.fillStyle = '#283946'
  c.strokeStyle = '#af9270'
  c.lineWidth = 0.06
  c.beginPath()
  for (let k = 0; k <= 96; k++) {
    const p = shoreline((k / 96) * Math.PI * 2)
    if (!k) c.moveTo(p.x, p.z)
    else c.lineTo(p.x, p.z)
  }
  c.closePath()
  c.fill()
  c.stroke()
  for (const p of pillars) {
    c.fillStyle = '#53606a'
    c.beginPath()
    c.arc(p.x, p.z, p.r, 0, Math.PI * 2)
    c.fill()
  }
  for (const a of [s.master, ...s.enemies, s.player]) {
    if (a.hp <= 0) continue
    c.save()
    c.translate(a.x, a.z)
    c.rotate(-a.facing)
    c.fillStyle = a.kind === 'student' ? '#d5b67b' : a.kind === 'master' ? '#e0d9cc' : '#bb7183'
    c.beginPath()
    c.moveTo(0, 0.65)
    c.lineTo(-0.32, -0.26)
    c.lineTo(0.32, -0.26)
    c.closePath()
    c.fill()
    c.restore()
  }
  for (const e of s.effects) {
    c.strokeStyle = 'hsl(' + e.hue + ' 65% 67%)'
    c.beginPath()
    c.arc(e.x, e.z, 0.15 + (e.age / e.life) * e.size, 0, Math.PI * 2)
    c.stroke()
  }
  c.restore()
}
function render() {
  const s = combat.state,
    t = manual ? s.frame / 60 : playedTime
  if (view) view.draw(s, t, snap)
  else flatDraw(s)
  snap = false
}
function loop(ts: number) {
  requestAnimationFrame(loop)
  if (!lastTs) lastTs = ts
  const ms = ts - lastTs
  lastTs = ts
  if (document.hidden) return
  if (ms > 0 && ms < 1500) {
    samples.push(ms)
    if (samples.length > 120) samples.shift()
    sampleFrame++
    if (sampleFrame % 30 === 0) {
      const a = [...samples].sort((a, b) => a - b),
        mean = a.reduce((x, y) => x + y, 0) / a.length
      frameStats = {
        fps: 1000 / mean,
        medianMs: a[Math.floor(a.length * 0.5)],
        p95Ms: a[Math.min(a.length - 1, Math.floor(a.length * 0.95))],
        maxMs: a.at(-1)!,
        samples: a.length
      }
      if (!manual && a.length >= 60) view?.tune(frameStats.medianMs)
    }
  }
  if (!manual && !ui.paused) {
    const dt = Math.min(0.1, ms / 1000)
    acc += dt
    playedTime += dt
    while (acc >= 1 / 60) {
      lastInput = combat.state.phase === 'battle' ? input() : {}
      combat.advance(1, lastInput)
      acc -= 1 / 60
    }
    sound.update(combat.state)
  } else acc = 0
  updateUI()
  render()
}
window.addEventListener('resize', () => {
  view?.resize()
  snap = true
})
function state() {
  const out = copy(combat.state)
  return {
    ...out,
    aiState: copy(out.ai),
    fps: frameStats.fps,
    frameTime: copy(frameStats),
    renderer: view ? 'WebGL2' : 'Canvas2D',
    assets: view ? { ...view.registry.status } : {},
    assetDetails: view?.assetDetails() || {}
  }
}
const api = {
  getState: state,
  reset: (opts: { seed?: number; stage?: Stage; initialState?: Partial<World> } = {}) => {
    epoch++
    judgeKey = ''
    forgeSequence++
    manual = true
    clearInput()
    ui.invalidate()
    view?.effects.clear()
    view?.cameraPreset('auto')
    combat.reset(opts)
    snap = true
    updateUI()
    return state()
  },
  step: (frames = 1, action: Input = {}) => {
    manual = true
    lastInput = action
    combat.advance(frames, action)
    updateUI()
    return state()
  },
  exportReplayBundle: () => combat.export(),
  loadReplayBundle: (bundle: Replay) => {
    epoch++
    judgeKey = ''
    forgeSequence++
    manual = true
    clearInput()
    ui.invalidate()
    view?.effects.clear()
    combat.load(bundle)
    snap = true
    updateUI()
    return state()
  },
  scanWalkableGrid: () => scanWalkableGrid(combat.state.arenaLimit),
  cameraPresets,
  setCameraPreset: (id: string | number) => {
    const p = view?.cameraPreset(id) || 'auto'
    snap = true
    render()
    return p
  },
  setReviewHUD: (visible: boolean) => {
    ui.review = !visible
    updateUI()
  },
  resume: () => {
    manual = false
    lastTs = 0
    acc = 0
    clearInput()
  },
  renderFrame: () => {
    snap = true
    render()
  }
}
declare global {
  interface Window {
    __ZHANYUAN_DEBUG__: typeof api
  }
}
window.__ZHANYUAN_DEBUG__ = api
updateUI()
render()
performance.mark('zhanyuan:first-frame')
requestAnimationFrame(loop)
