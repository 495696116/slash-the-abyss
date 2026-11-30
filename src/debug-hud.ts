import { clearance } from './arena'
import { routeClearance } from './route'
import type { World } from './types'

const up = ['KeyW', 'ArrowUp'], down = ['KeyS', 'ArrowDown']
const left = ['KeyA', 'ArrowLeft'], right = ['KeyD', 'ArrowRight']
const opposite = new Map<string, string[]>()
for (const [axis, reverse] of [[up, down], [down, up], [left, right], [right, left]])
  for (const code of axis) opposite.set(code, reverse)

const held = new Set<string>()
const recent: string[] = []
const forwarded = new WeakSet<Event>()
let world: World | undefined
let info: HTMLElement | undefined
let probe: HTMLElement | null = null
let nextRead = 0

function record(event: string) {
  if (recent.length === 8) recent.shift()
  recent.push(event)
  nextRead = 0
}

// Feed releases and the L alias through the same game input path as the native keys.
// This also covers the Canvas2D renderer and preserves the fixed-step/replay boundary.
function forward(target: EventTarget, type: 'keydown' | 'keyup', code: string) {
  const e = new KeyboardEvent(type, { code, key: code === 'Space' ? ' ' : code, bubbles: true, cancelable: true })
  forwarded.add(e)
  target.dispatchEvent(e)
}
function releaseMovement(codes: Iterable<string>) {
  for (const code of codes) {
    if (held.delete(code)) forward(window, 'keyup', code)
  }
}
function keyboard(e: KeyboardEvent) {
  if (forwarded.has(e)) return
  const press = e.type === 'keydown'
  if (/^(Meta|Alt|Control)(Left|Right)$/.test(e.code)) releaseMovement(opposite.keys())
  if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable=true]')) {
    if (!press) held.delete(e.code)
    return
  }
  const reverse = opposite.get(e.code)
  if (press && reverse) {
    // An OS repeat after a cancelled direction must not resurrect the stale press.
    if ((e.repeat && !held.has(e.code)) || e.metaKey || e.ctrlKey || e.altKey) {
      e.stopImmediatePropagation()
      return
    }
    if (!e.repeat) releaseMovement(reverse)
  }
  if (press) held.add(e.code)
  else held.delete(e.code)
  if (!e.repeat) record((press ? '↓' : '↑') + e.code)
  if (press && !e.repeat && e.code === 'F3') requestAnimationFrame(showExtra)
  if (press && !e.repeat && e.code === 'KeyL' && !e.altKey && !e.ctrlKey && !e.metaKey &&
      document.querySelector('.story.battle') && !document.querySelector('.pavo-film:not([hidden]), dialog[open]')) {
    e.preventDefault()
    const target = e.target instanceof Element ? e.target : document.body
    forward(target, 'keydown', 'Space')
    if (!held.has('Space')) forward(target, 'keyup', 'Space')
  }
}

function showExtra() {
  probe = document.querySelector<HTMLElement>('#interface .probe')
  if (!probe || probe.hidden) return
  if (!info) {
    const shell = document.createElement('aside'), style = document.createElement('style')
    shell.className = 'combat-diagnostics'
    style.textContent = `
      .combat-diagnostics{position:fixed;z-index:12;left:12px;top:12px;max-width:min(30em,86vw);
        padding:8px 10px;background:#0a111ccb;color:#d0decb;border:1px solid #a99a6e77;
        font:11px/1.45 ui-monospace,monospace;white-space:pre-wrap;pointer-events:none}
      .combat-diagnostics:not(:has(.probe:not([hidden]))){display:none}
      .combat-diagnostics .probe{position:static;margin:0;padding:0;border:0;background:none;
        max-width:none;color:inherit;font:inherit;overflow-wrap:anywhere}`
    info = document.createElement('div')
    probe.before(shell)
    shell.append(style, probe, info)
  }
  nextRead = 0
  updateInfo()
  if (!world) scheduleFlatRead()
}
let flatRead = 0
function scheduleFlatRead() {
  window.clearTimeout(flatRead)
  if (!probe || probe.hidden || world) return
  flatRead = window.setTimeout(() => { updateInfo(); scheduleFlatRead() }, 150)
}
function updateInfo() {
  if (!info || !probe || probe.hidden || performance.now() < nextRead) return
  nextRead = performance.now() + 120
  const s = world ?? window.__ZHANYUAN_DEBUG__?.getState()
  if (!s) return
  const p = s.player
  const room = s.ruleset === '2.0'
    ? routeClearance(p.x, p.z, p.radius, s.stage, s.stage === 2 && s.ai.law.arenaShrinkLightning)
    : clearance(p.x, p.z, p.radius, s.arenaLimit)
  info.textContent = [
    '按住 ' + ([...held].join(' ') || '—'),
    '距边界 ' + room.toFixed(2) + ' m',
    '最近输入 ' + (recent.join('  ') || '—')
  ].join('\n')
}

export function updateDebugHud(s: World) {
  world = s
  if (info) updateInfo()
}

window.addEventListener('keydown', keyboard, true)
window.addEventListener('keyup', keyboard, true)
window.addEventListener('blur', () => {
  releaseMovement(opposite.keys())
  for (const code of held) if (!code.startsWith('Shift')) held.delete(code)
  record('失焦')
})
window.addEventListener('focus', () => releaseMovement(opposite.keys()))
for (const type of ['mousedown', 'mouseup'] as const)
  window.addEventListener(type, e => {
    const key = 'Mouse' + e.button
    if (type === 'mousedown' ? !(e.target instanceof Element && e.target.closest('#world')) : !held.has(key)) return
    if (type === 'mousedown') held.add(key)
    else held.delete(key)
    record((type === 'mousedown' ? '↓' : '↑') + key)
  }, true)
