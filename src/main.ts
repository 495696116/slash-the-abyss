import './style.css'
import { CLIENT_ORACLE_TIMEOUT_MS } from '../shared/oracle-policy.mjs'
import { CutsceneManager, presentationReady, refreshPresentation } from './cutscenes'
import { fullstack } from './deployment'
import { Combat } from './combat'
import { scanWalkableGrid } from './arena'
import { cameraPresets, View } from './view'
import { UI, type OracleAudit } from './ui'
import { updateDebugHud } from './debug-hud'
import { AudioDirector } from './sound'
import { HighlightClock } from './highlight'
import { scanRoute, roadWidth, centerX, groundY, archColumns, bridgeNorth } from './route'
import { copy, strikeAim, type Input, type Replay, type Soul, type Stage, type StrikeAim, type Verdict, type World } from './types'
import { localJudge, localSoul, cleanStats } from '../shared/rules.mjs'

let canvas = document.querySelector<HTMLCanvasElement>('#world')!
const combat = new Combat(),
  highlight = new HighlightClock(),
  sound = new AudioDirector()
const films = new CutsceneManager(
  (active) => {
    clearInput()
    sound.cinema(active)
  },
  () => sound.muted,
  toggleSound
)
let view: View | null = null,
  flat: CanvasRenderingContext2D | null = null
try {
  if (
    window.WebGL2RenderingContext &&
    canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' })
  )
    view = new View(canvas)
} catch (error) {
  console.error('三维场景初始化失败', error)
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
  aim: Partial<StrikeAim> = {}
let mouseDown = -1,
  charged = false,
  mouseGuard = false,
  parryPressedLatch = 0,
  manual = false,
  snap = true,
  epoch = 0,
  judgeKey = '',
  forgeSequence = 0
const chargeMs = 260
let mouseStrike: { key: 'light' | 'heavy'; aim?: StrikeAim } | undefined
let pointerX = 0, pointerY = 0, wheelTime = -Infinity
let soundPaused = false
const sglangDeadline = Number(document.querySelector<HTMLMetaElement>('meta[name="zhanyuan-oracle-timeout"]')?.content)
const oracleDeadline = Number.isInteger(sglangDeadline) && sglangDeadline >= 8000 && sglangDeadline <= 90000
  ? sglangDeadline + 2500 : CLIENT_ORACLE_TIMEOUT_MS
let lastTs = 0,
  acc = 0,
  playedTime = 0,
  samples: number[] = [],
  sampleFrame = 0,
  frameStats = { fps: 0, medianMs: 0, p95Ms: 0, maxMs: 0, samples: 0 }
function toggleSound() {
  sound.toggle()
  ui.soundIcon()
  films.syncMute()
}
function clearInput() {
  held.clear()
  touch.clear()
  edges = {}
  mouseDown = -1
  charged = false
  mouseGuard = false
  mouseStrike = undefined
  wheelTime = -Infinity
  view?.look(0)
  parryPressedLatch = 0
  aim = {}
}
function localOracle<T extends { provider: string }>(compute: () => T): T & { _audit: OracleAudit } {
  const started = performance.now(), result = compute()
  return { ...result, _audit: {
    source: 'local', model: result.provider, latencyMs: performance.now() - started, ruleClamped: false
  } }
}
function oracle<T>(route: string, payload: unknown, fallback: T): Promise<T> {
  if (!fullstack) return Promise.resolve(fallback)
  return (async () => {
    const abort = new AbortController(),
      timer = window.setTimeout(() => abort.abort(), oracleDeadline)
    try {
      const res = await fetch('/api/' + route, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: abort.signal
      })
      if (!res.ok) return fallback
      const data = await res.json()
      return ['local', 'modelscope', 'dashscope', 'openai'].includes(data?.source) ? data : fallback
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
      brothers: s.brothers,
      stats: copy(s.stats),
      history: copy([...s.priorHistory, ...s.history.slice(0, stage - 1)].slice(-2)),
      mind: copy(s.ai.mind)
    }
  ui.setJudgeInput(s, payload)
  const verdict = await oracle<Verdict>('master-judge', payload, localOracle(() => localJudge(payload)))
  if (
    epoch === version &&
    combat.state.stage === stage &&
    ['interlude', 'ending', 'victory'].includes(combat.state.phase)
  ) {
    submit({ command: 'judge', verdict })
    if (stage === 3 && !manual && !s.freeTrial) {
      try {
        localStorage.setItem(
          'zy-master-memory-v2',
          JSON.stringify({ mind: verdict.mind, history: s.history.slice(-2) })
        )
      } catch {}
    }
  }
}
async function forge(intent: string) {
  const s = combat.state
  if (s.phase !== 'interlude') return
  const version = epoch,
    seq = ++forgeSequence,
    stage = s.stage
  ui.setCraft(true)
  const soul = await oracle<Soul>('forge-soul', { intent }, localOracle(() => localSoul(intent)))
  if (version !== epoch || seq !== forgeSequence || s.stage !== stage || s.phase !== 'interlude') return
  submit({ command: 'forge', soul })
  ui.setCraft(false)
}
function restoreMasterMind() {
  try {
    const saved = JSON.parse(localStorage.getItem('zy-master-memory-v2') || 'null')
    if (saved && Array.isArray(saved.mind?.memory) && Array.isArray(saved.history)) {
      const m = saved.mind
      combat.state.ai.mind = {
        concern: Math.min(100, Math.max(0, Number(m.concern) || 85)),
        approval: Math.min(100, Math.max(0, Number(m.approval) || 12)),
        flaw: String(m.flaw || 'untested').slice(0, 20),
        memory: m.memory.filter((x: unknown) => typeof x === 'string').slice(-3)
      }
      combat.state.priorHistory = saved.history.slice(-2).map(cleanStats)
    }
  } catch {}
}
function start() {
  if (!ui.canStart) return
  sound.unlock()
  clearInput()
  if (combat.state.phase === 'title') {
    restoreMasterMind()
    // Capture the same inherited memory at the start of an exported input replay.
    combat.reset({ seed: combat.state.seed, initialState: copy(combat.state) })
    manual = false
    void films.playLatest('intro', () => {
      sound.skipIntro()
    })
    submit({ command: 'start' })
    snap = true
  }
}
function newRun() {
  highlight.reset()
  films.reset()
  sound.reset()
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
  listen: () => sound.unlock(),
  command: (c) => {
    sound.unlock()
    clearInput()
    if (c === 'trial' || c === 'retry') {
      judgeKey = ''
      epoch++
    }
    if (c === 'trial' && combat.state.phase === 'title') {
      if (!ui.canStart) return
      const souls = [localSoul('三道绯红刀气'), localSoul('弹反时放出连锁雷霆')]
      combat.reset({ seed: combat.state.seed, stage: 3, initialState: { freeTrial: true, souls } })
      manual = false
      snap = true
      updateUI()
      return
    }
    if (c === 'continue') void refreshPresentation().then(cast => sound.overrides(cast))
    submit({ command: c })
    snap = true
  },
  forge,
  mute: toggleSound,
  muted: () => sound.muted,
  replay: newRun,
  camera: (id) => view?.cameraPreset(id),
  hold: (act, down) => {
    sound.unlock()
    if (down) {
      if (act === 'guard' && !touch.has(act)) parryPressedLatch++
      touch.add(act)
      if (['light', 'heavy', 'dodge', 'q', 'e', 'drink', 'ult'].includes(act))
        edges = { ...edges, [act]: true }
    } else touch.delete(act)
  }
})
let presentationLoaded = false
void presentationReady.then((cast) => {
  sound.overrides(cast)
  presentationLoaded = true
  updateUI()
})
function updateUI() {
  const s = combat.state
  ui.setLoading(Math.min(view ? view.progress() : 1, presentationLoaded ? 1 : 0.97), view?.loadError)
  ui.draw(s, films.playing)
  updateDebugHud(s, ui.drawProbe(s, frameStats, lastInput))
  void judge()
}
window.addEventListener('keydown', (e) => {
  if (films.playing) {
    if (e.code === 'KeyM' && !e.repeat) {
      e.preventDefault()
      toggleSound()
    } else if (e.code === 'Space' && !e.repeat) {
      if (document.activeElement instanceof HTMLElement && document.activeElement.closest('.film-mute'))
        return
      e.preventDefault()
      films.skip()
    }
    return
  }
  if (combat.state.phase === 'title') {
    ui.titleKey(e)
    return
  }
  if (e.code === 'Escape' && !e.repeat) {
    if (ui.paused) return
    ui.help()
    clearInput()
    return
  }
  const target = e.target as HTMLElement
  if (target.closest('input, textarea, select, [contenteditable=true]')) return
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
      toggleSound()
    }
    return
  }
  if (ui.paused) return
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
    'KeyE',
    'KeyF',
    'KeyR',
    'KeyV',
    'Tab'
  ]
  if (!allowed.includes(e.code) || combat.state.phase !== 'battle') return
  e.preventDefault()
  sound.unlock()
  if (e.code === 'KeyK' && !held.has(e.code) && !e.repeat) parryPressedLatch++
  held.add(e.code)
  if (e.repeat) return
  if (e.code === 'Tab') edges.focus = 'toggle'
  if (e.code === 'KeyJ') edges.light = true
  if (e.code === 'KeyU') edges.heavy = true
  if (['Space', 'ShiftLeft', 'ShiftRight'].includes(e.code)) edges.dodge = true
  if (e.code === 'KeyQ') edges.q = true
  if (e.code === 'KeyF') edges.e = true
  if (e.code === 'KeyV') edges.ult = true
  if (e.code === 'KeyE' || e.code === 'KeyR') edges.drink = true
})
window.addEventListener('keyup', (e) => held.delete(e.code))
window.addEventListener('blur', clearInput)
document.addEventListener('visibilitychange', () => {
  lastTs = 0
  acc = 0
  clearInput()
})
function battleSurface() {
  const s = combat.state
  return s.phase === 'battle' && !ui.paused && !films.playing && s.enemies[0]?.mode !== 'awaken'
}
document.addEventListener('contextmenu', (e) => {
  const node = e.composedPath()[0]
  if (node instanceof HTMLElement && (node.closest('input, textarea') || node.isContentEditable)) return
  e.preventDefault()
}, true)
function queueMouseStrike(key: 'light' | 'heavy', x: number, y: number) {
  mouseStrike = { key, aim: strikeAim(view?.aim(x, y) || {}, combat.state.player) }
}
function pressMouse(e: MouseEvent) {
  if (!battleSurface()) return
  sound.unlock()
  aim = view?.aim(e.clientX, e.clientY) || {}
  e.preventDefault()
  if (e.button === 1) edges.focus = 'toggle'
  if (e.button === 2) {
    if (!mouseGuard) parryPressedLatch++
    mouseGuard = true
    e.preventDefault()
    return
  }
  if (e.button === 0 && mouseDown < 0) {
    pointerX = e.clientX
    pointerY = e.clientY
    mouseDown = performance.now()
    charged = false
  }
}
// Mouse events report independent button transitions even while another button is held.
canvas.addEventListener('mousedown', pressMouse)
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' || !battleSurface()) return
  canvas.setPointerCapture(e.pointerId)
  pressMouse(e)
})
canvas.addEventListener('pointermove', (e) => {
  pointerX = e.clientX
  pointerY = e.clientY
  if (e.pointerType === 'mouse' && battleSurface()) {
    aim = view?.aim(e.clientX, e.clientY) || {}
    const bounds = canvas.getBoundingClientRect()
    view?.look(2 * (e.clientX - bounds.left) / bounds.width - 1)
  }
})
canvas.addEventListener('pointerleave', () => view?.look(0))
canvas.addEventListener('wheel', (e) => {
  if (!battleSurface() || !e.deltaY || e.ctrlKey) return
  e.preventDefault()
  const now = performance.now()
  if (now - wheelTime > 140) edges.focus = e.deltaY > 0 ? 'next' : 'previous'
  wheelTime = now
}, { passive: false })
function releaseMouse(e: MouseEvent) {
  if (e.button === 2) mouseGuard = false
  if (e.button === 0 && mouseDown >= 0) {
    if (!charged && battleSurface()) {
      queueMouseStrike(performance.now() - mouseDown >= chargeMs ? 'heavy' : 'light', e.clientX, e.clientY)
    }
    mouseDown = -1
    charged = false
  }
}
window.addEventListener('mouseup', releaseMouse)
canvas.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') releaseMouse(e) })
canvas.addEventListener('pointercancel', clearInput)
function input(): Input {
  if (mouseDown >= 0 && !charged && performance.now() - mouseDown >= chargeMs) {
    queueMouseStrike('heavy', pointerX, pointerY)
    charged = true
  }
  const any = (...keys: string[]) => keys.some((k) => held.has(k) || touch.has(k))
  const x = Number(any('KeyD', 'ArrowRight', 'right')) - Number(any('KeyA', 'ArrowLeft', 'left')),
    z = Number(any('KeyS', 'ArrowDown', 'down')) - Number(any('KeyW', 'ArrowUp', 'up'))
  const movement = view?.movement(x, z) || { x, z }
  const i = {
    ...edges,
    ...(parryPressedLatch ? { parryPressed: true } : {}),
    ...(movement.x ? { x: movement.x } : {}),
    ...(movement.z ? { z: movement.z } : {}),
    ...(mouseGuard || any('KeyK', 'guard') ? { guard: true } : {})
  }
  if (parryPressedLatch) parryPressedLatch--
  const strike = edges.light || edges.heavy ? undefined : mouseStrike
  mouseStrike = undefined
  if (strike) {
    i[strike.key] = true
    Object.assign(i, strike.aim)
  } else if (mouseGuard && !i.light && !i.heavy) Object.assign(i, aim)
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
  c.translate(-s.player.x, -s.player.z)
  c.beginPath()
  for (let k = -18; k <= 18; k++) {
    const z = s.player.z + k,
      x = centerX(z) - roadWidth(z)
    if (k === -18) c.moveTo(x, z)
    else c.lineTo(x, z)
  }
  for (let k = 18; k >= -18; k--) {
    const z = s.player.z + k
    c.lineTo(centerX(z) + roadWidth(z), z)
  }
  c.closePath()
  c.fill()
  c.stroke()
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
let titleRigReady = false
function render() {
  const s = combat.state,
    t = manual ? s.frame / 60 : playedTime
  // Bind the rigs for shader warmup, then prime their loaded pose behind the painting.
  if (s.phase === 'title') {
    if (!snap && (!view?.ready || titleRigReady)) return
    titleRigReady = view?.ready ?? true
  }
  if (manual) highlight.update(s, 0, true)
  if (view) {
    view.scene.userData.hideCombatHUD = ui.hideCombatHUD
    view.draw(s, t, snap, highlight.strength)
  } else flatDraw(s)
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
  if (ui.paused !== soundPaused) {
    soundPaused = ui.paused
    clearInput()
    sound.pause(soundPaused)
  }
  const dt = Math.min(0.1, ms / 1000)
  if (!manual && !ui.paused && !films.playing) highlight.update(combat.state, dt, false)
  if (!manual && !highlight.finalBlow)
    films.observe(combat.state.phase, () => {
      sound.coveredScene(combat.state.phase)
      submit({ command: 'filmEnd' })
    })
  if (!manual && !ui.paused && !films.playing) {
    acc += dt * highlight.scale
    playedTime += dt * highlight.scale
    while (acc >= 1 / 60) {
      lastInput = battleSurface() ? input() : {}
      combat.advance(1, lastInput)
      if (!battleSurface() && (mouseDown >= 0 || mouseGuard || mouseStrike || held.size || touch.size)) clearInput()
      acc -= 1 / 60
    }
  } else acc = 0
  if (!ui.paused && !films.playing)
    sound.update(combat.state, !manual, !manual && films.hasScene(combat.state.phase))
  updateUI()
  if (!films.opaque) render()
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
    timeScale: highlight.scale,
    camera: view?.cameraEvidence(),
    assets: view ? { ...view.registry.status } : {},
    assetDetails: view?.assetDetails() || {},
    ready: ui.canStart,
    presentation: films.assets,
    audioPlayback: { ...sound.evidence(), cinema: [...films.heard] },
    cinematicVideo: films.playing,
    gateRig: view?.gateEvidence(),
    grassInstances: view?.grass.count || 0,
    grassPlacement: view?.grass.placement,
    terracePillars:
      out.stage === 1
        ? archColumns
        : [-1, 1].map((side) => ({
            x: centerX(bridgeNorth) + side * (roadWidth(bridgeNorth) - 0.05),
            z: bridgeNorth
          })),
    altitude: groundY(out.player.x, out.player.z)
  }
}
const api = {
  getState: state,
  setCaptureResolution: () => view?.setCaptureResolution(),
  impactEvidence: (id: number) => view?.effects.impactEvidence(id),
  frameSubjects: () => view?.frameSubjects(),
  measureBridgeStances: () => view?.measureBridgeStances(),
  measureHands: () => view?.measureHands(),
  measureHeroCarry: () => view?.measureHeroCarry(),
  reset: (opts: { seed?: number; stage?: Stage; initialState?: Partial<World> } = {}) => {
    highlight.reset()
    epoch++
    judgeKey = ''
    forgeSequence++
    manual = true
    films.reset()
    sound.reset()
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
    highlight.reset()
    epoch++
    judgeKey = ''
    forgeSequence++
    manual = true
    films.reset()
    sound.reset()
    clearInput()
    ui.invalidate()
    view?.effects.clear()
    combat.load(bundle)
    snap = true
    updateUI()
    return state()
  },
  scanWalkableGrid: (stage: Stage | 0 = 0) =>
    combat.state.ruleset === '2.0'
      ? scanRoute(stage, stage === 2 && combat.state.ai.law.arenaShrinkLightning)
      : scanWalkableGrid(combat.state.arenaLimit),
  cameraPresets,
  setCameraPreset: (id: string | number) => {
    const p = view?.cameraPreset(id) || 'auto'
    snap = true
    render()
    return p
  },
  setReviewHUD: (visible: boolean) => {
    ui.review = !visible
    document.getElementById('interface')!.classList.toggle('review-hidden', !visible)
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
