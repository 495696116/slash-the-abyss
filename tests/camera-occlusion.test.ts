// Public controls run on the production preview. Two geometry fixtures also need unbundled classes.
import assert from 'node:assert/strict'
import { after, before, test, type TestContext } from 'node:test'
import { chromium, type Browser, type Page } from 'playwright'
import { createServer, type ViteDevServer } from 'vite'
import { duelist } from './duelist.mjs'
import { localSoul } from '../shared/rules.mjs'
import type { Mesh, MeshStandardMaterial, Object3D, PerspectiveCamera, SkinnedMesh } from 'three'
import type { Scenery } from '../src/scenery.ts'
import type { View } from '../src/view.ts'
import type { Figure } from '../src/figures.ts'

let browser: Browser, page: Page
let fixtures: ViteDevServer | undefined
const preview = process.env.PREVIEW_URL || 'http://127.0.0.1:4399'
const errors: string[] = []
function observe(page: Page) {
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
}
before(async () => {
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || (process.platform === 'darwin' ? 'chrome' : undefined),
    args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--mute-audio'] : ['--mute-audio']
  })
  page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  observe(page)
  await page.goto(preview)
  await page.waitForFunction(() => window.__ZHANYUAN_DEBUG__?.getState().ready)
})
async function gameModule(t: TestContext, name: string) {
  if (!fixtures) {
    fixtures = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false } })
    await fixtures.listen()
  }
  const fixture = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  t.after(() => fixture.close())
  observe(fixture)
  await fixture.addInitScript(() => performance.setResourceTimingBufferSize(2000))
  await fixture.goto(fixtures.resolvedUrls!.local[0])
  await fixture.waitForFunction(() => window.__ZHANYUAN_DEBUG__?.getState().ready)
  const url = await fixture.evaluate(name => performance.getEntriesByType('resource')
    .find(entry => new URL(entry.name).pathname.endsWith('/src/' + name + '.ts'))!.name, name)
  return { fixture, url }
}
after(async () => {
  try { await browser?.close() } finally { await fixtures?.close() }
  assert.deepEqual(errors, [])
})

test('normal combat frames the swordsman at one sixth to one fifth of the screen', async t => {
  const { fixture, url } = await gameModule(t, 'view')
  const measure = () => fixture.evaluate(async url => {
    const game = window.__ZHANYUAN_DEBUG__, { View } = await import(url)
    let view!: View
    const draw = View.prototype.draw
    View.prototype.draw = function (...args: Parameters<View['draw']>) { view = this; return draw.apply(this, args) }
    try { game.renderFrame() } finally { View.prototype.draw = draw }
    return ([[1, 2.5], [1, 9], [2, 2.5]] as const).map(([stage, gap]) => {
      const s = game.reset({ stage })
      const z = stage === 1 ? 37 : 1
      const player = { ...s.player, x: stage === 1 ? 3 : 0, z, facing: Math.PI }
      const enemies = s.enemies.map((e, i) => ({ ...e, x: player.x + i, z: z - gap - i }))
      game.reset({ stage, initialState: { player, enemies } })
      game.renderFrame()
      const figure: Figure = Reflect.get(view, 'figures').get('student')
      const point = figure.root.position.clone()
      let top = Infinity, bottom = -Infinity
      const meshes = figure.external!.getObjectsByProperty('isSkinnedMesh', true) as SkinnedMesh[]
      for (const mesh of meshes) {
        const count = mesh.geometry.getAttribute('position').count
        for (let i = 0; i < count; i++) {
          mesh.getVertexPosition(i, point)
          mesh.localToWorld(point).project(view.camera)
          top = Math.min(top, (1 - point.y) / 2)
          bottom = Math.max(bottom, (1 - point.y) / 2)
        }
      }
      const foot = figure.root.getWorldPosition(point), eye = view.camera.position
      const range = Math.hypot(eye.x - foot.x, eye.z - foot.z)
      const elevation = Math.atan2(eye.y - foot.y, range) * 180 / Math.PI
      return { viewport: innerWidth, stage, gap, height: bottom - top, top, bottom, range, elevation }
    })
  }, url)
  const samples = await measure()
  await fixture.setViewportSize({ width: 720, height: 1024 })
  samples.push(...await measure())
  console.log(JSON.stringify({ combatFraming: samples }))
  for (const shot of samples) {
    assert.ok(shot.height >= .16 && shot.height <= .20, JSON.stringify(shot))
    assert.ok(shot.range > 6.5 && shot.elevation >= 30 && shot.elevation <= 35, JSON.stringify(shot))
  }
})

test('loaded scenery fades only on the eye–chest segment and reuses opaque materials across six passes', async t => {
  const { fixture, url } = await gameModule(t, 'scenery')
  const results = await fixture.evaluate(async url => {
    const game = window.__ZHANYUAN_DEBUG__, state = game.reset({ stage: 3 })
    const { Scenery } = await import(url)
    const { archColumns } = await import(new URL('./route.ts', url).href)
    let scene!: Scenery, camera!: PerspectiveCamera
    const update = Scenery.prototype.update
    Scenery.prototype.update = function (...args: Parameters<Scenery['update']>) {
      scene = this
      camera = args[2].clone()
      return update.apply(this, args)
    }
    try { game.renderFrame() } finally { Scenery.prototype.update = update }
    const results = []
    function surface(node: Object3D) {
      const mesh = node.getObjectByProperty('isMesh', true) as Mesh
      return (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as MeshStandardMaterial
    }
    for (const id of ['P04', 'P05', 'P06', 'P02', 'P03', 'P08']) {
      const nodes = scene.root.getObjectsByProperty('name', id), node = nodes[0]
      const mesh = node.getObjectByProperty('isMesh', true) as Mesh
      mesh.geometry.computeBoundingBox()
      const center = mesh.localToWorld(mesh.geometry.boundingBox!.getCenter(node.position.clone()))
      if (id === 'P02') center.set(archColumns[0].x, node.position.y + 2, archColumns[0].z)
      const eye = center.clone(), chest = center.clone()
      const set = (a: number, b: number, frames: number, lift = 0) => {
        eye.copy(center); eye.z += a; eye.y += lift
        chest.copy(center); chest.z += b; chest.y += lift
        camera.position.copy(eye)
        for (let i = 0; i < frames; i++) scene.update(state, i / 60, camera, chest, 1 / 60)
      }
      const m = surface(node)
      const other = nodes.at(-1)
      const otherMat = other && other !== node ? surface(other) : undefined
      set(18, 24, 60)
      set(18, -18, 1)
      const first = m.opacity
      set(18, -18, 60)
      const faded = [m.opacity, m.transparent, m.depthWrite]
      const independent = !otherMat || (otherMat !== m && otherMat.opacity === 1)
      for (let n = 0; n < 6; n++) {
        set(18, -18, 60)
        set(-24, -18, 60)
      }
      const behindEye = m.opacity
      set(18, -18, 60, 80)
      const above = m.opacity
      let passage: number | undefined
      if (id === 'P02') {
        center.x = node.position.x
        set(18, -18, 60)
        passage = m.opacity
      }
      results.push({ id, first, faded, behindEye, above, independent, passage,
        restored: [m.opacity, m.transparent, m.depthWrite], reused: surface(node) === m, roughness: m.roughness })
    }
    game.renderFrame()
    return results
  }, url)
  for (const r of results) {
    assert.ok(r.first > 0.25 && r.first < 1, JSON.stringify(r))
    assert.deepEqual(r.faded, [0.25, true, false], r.id)
    assert.deepEqual(r.restored, [1, false, true], r.id)
    assert.ok(r.reused && r.independent && r.behindEye === 1 && r.above === 1, JSON.stringify(r))
    if (r.id === 'P02') assert.equal(r.passage, 1)
    if (['P04', 'P05', 'P06'].includes(r.id)) assert.ok(r.roughness >= 0.88)
  }
})

test('local hitstop holds both actors, preserves queued aim and yields immediately to a roll', async () => {
  const cases = await page.evaluate(() => {
    const d = window.__ZHANYUAN_DEBUG__, base = d.reset({ stage: 1 })
    const player = { ...base.player, x: 3, z: 37, facing: Math.PI }
    const enemies = base.enemies.slice(0, 2).map((e, i) => ({ ...e, x: i ? 6 : 3, z: i ? 39 : 35.7, cooldown: 200 }))
    return ['light', 'heavy'].map(key => {
      d.reset({ initialState: { player, enemies, token: enemies[0].id } })
      const hit = d.step(key === 'heavy' ? 26 : 10, { [key]: true })
      const held = d.step(1, { heavy: true, aimX: 6, aimZ: 39 })
      const rolled = d.step(1, { dodge: true, x: 1, aimX: -3, aimZ: 26 })
      return { key, pair: [hit.player.stop, hit.enemies[0].stop], bullet: hit.bullet, cue: hit.highlight,
        hold: [held.player.age - hit.player.age, held.enemies[0].age - hit.enemies[0].age],
        observer: held.enemies[1].walk - hit.enemies[1].walk,
        roll: [rolled.player.mode, rolled.player.stop, rolled.enemies[0].stop],
        heldInput: [held.buffer, held.bufferAim?.aimX, held.bufferAim?.aimZ],
        rolledInput: rolled.inputQueue?.map(e => e.key) }
    })
  })
  for (const c of cases) {
    const stop = c.key === 'heavy' ? 0.11 : 0.065
    assert.deepEqual(c.pair, [stop, stop])
    assert.deepEqual(c.hold, [0, 0])
    assert.equal(c.bullet, 0)
    assert.equal(c.cue, undefined)
    assert.ok(c.observer > 0)
    assert.deepEqual(c.roll.slice(0, 2), ['dodge', 0])
    assert.ok(Number(c.roll[2]) > 0)
    assert.deepEqual(c.heldInput, ['heavy', 6, 39])
    assert.deepEqual(c.rolledInput, [])
  }
})

test('a skipped awakening hands back the eye, orientation and FOV over 0.45 seconds', async t => {
  const { fixture, url } = await gameModule(t, 'view')
  const result = await fixture.evaluate(async url => {
    const game = window.__ZHANYUAN_DEBUG__, state = game.reset({ stage: 3 })
    const { View } = await import(url)
    const { terrainY } = await import(new URL('./terrain.ts', url).href)
    let view!: View
    const draw = View.prototype.draw
    View.prototype.draw = function (...args: Parameters<View['draw']>) { view = this; return draw.apply(this, args) }
    try { game.renderFrame() } finally { View.prototype.draw = draw }
    Object.assign(state.player, { x: 1, z: -30 })
    const boss = state.enemies[0]
    Object.assign(boss, { x: 4, z: -32, mode: 'awaken', duration: 83, age: 5 })
    view.draw(state, 100, true)
    const start = view.camera.position.clone(), orientation = view.camera.quaternion.clone(), fov = view.camera.fov
    boss.mode = 'rushAim'
    view.draw(state, 100 + 1 / 60, true)
    const first = { eye: view.camera.position.distanceTo(start), angle: view.camera.quaternion.angleTo(orientation),
      fov: Math.abs(view.camera.fov - fov), elapsed: view.cameraEvidence().handoff }
    let farthest = 0, clearance = Infinity
    for (let frame = 2; frame <= 28; frame++) {
      view.draw(state, 100 + frame / 60)
      farthest = Math.max(farthest, view.cameraEvidence().focusDistance)
      const { x, y, z } = view.camera.position
      clearance = Math.min(clearance, y - terrainY(x, z))
    }
    return { first, traveled: view.camera.position.distanceTo(start), farthest, clearance, elapsed: view.cameraEvidence().handoff }
  }, url)
  assert.ok(result.first.eye < 0.35 && result.first.angle < 0.12 && result.first.fov < 0.4, JSON.stringify(result))
  assert.ok(result.traveled > result.first.eye * 8)
  assert.ok(Math.abs(result.first.elapsed - 1 / 60) < 1e-8 && result.elapsed === 0.45)
  assert.ok(result.farthest <= 3.500001 && result.clearance >= 0.31999)
})

test('roll priority covers both sides of a swing and the flask, with stun and ultimate release protected', async () => {
  const result = await page.evaluate(() => {
    const d = window.__ZHANYUAN_DEBUG__, base = d.reset({ stage: 1 })
    const interrupts = []
    for (const [mode, duration] of [['light', 27], ['heavy', 53], ['guard', 0]] as const) {
      for (const age of [1, Math.max(0, duration - 2)]) {
        d.reset({ initialState: { player: { ...base.player, mode, duration, age, stop: .065 } } })
        interrupts.push(d.step(1, { dodge: true }).player.mode)
      }
    }
    d.reset({ initialState: { player: { ...base.player, hp: 50 } } })
    const drink = d.step(1, { drink: true }).player.mode
    interrupts.push(d.step(1, { dodge: true }).player.mode)
    d.reset({ initialState: { player: { ...base.player, mode: 'stun', duration: 5, age: 0 } } })
    const stun = d.step(1, { dodge: true }).player.mode
    const afterStun = d.step(4).player.mode
    d.reset({ stage: 1 })
    d.step(1, { ult: true })
    const release = d.step(1, { dodge: true }).player.mode
    const afterRelease = d.step(10).player.mode
    const player = { ...base.player, x: 3, z: 37, facing: Math.PI }
    const enemy = { ...base.enemies[0], x: 3, z: 36.22, mode: 'stun' as const, duration: 9000 }
    d.reset({ initialState: { player, enemies: [enemy] } })
    const cut = d.step(9, { light: true })
    const dodge = (duelRevision: number, z: number) => {
      d.reset({ initialState: { duelRevision, player, energy: 40, enemies: [
        { ...enemy, z, facing: 0, mode: 'windup', age: 30, duration: 36 }
      ], token: enemy.id } })
      d.step(1, { dodge: true, x: 1 })
      const s = d.step(10)
      return { feedback: [s.effects.some(e => e.type === 'perfectDodge'), s.highlight?.kind || '', s.bullet > 0], energy: s.energy }
    }
    const legacy = dodge(5, 35.5), perfect = dodge(6, 35.5), miss = dodge(6, 27)
    return { interrupts, drink, stun, afterStun, release, afterRelease, dx: cut.player.x - player.x,
      dz: cut.player.z - player.z, dodges: [legacy.feedback, perfect.feedback, miss.feedback], refund: perfect.energy - miss.energy }
  })
  assert.deepEqual(result.interrupts, Array(7).fill('dodge'))
  assert.deepEqual([result.drink, result.stun, result.afterStun, result.release, result.afterRelease],
    ['recover', 'stun', 'dodge', 'cast', 'dodge'])
  assert.equal(Math.hypot(result.dx, result.dz), 0)
  assert.deepEqual(result.dodges, [[true, 'dodge', true], [true, 'dodge', false], [false, '', false]])
  assert.ok(Math.abs(result.refund - 16) < 1e-8)
})

test('nine adjacent-target clicks retain their ground point through both attack buffers', async () => {
  for (const [a, b, z] of [[2.4, 4.3, 35.2], [1.65, 4.4, 36.7], [4.45, 2.45, 35.45]]) {
    for (const mode of ['idle', 'light', 'heavy'] as const) {
      const marks = await page.evaluate(({ a, b, z, mode }) => {
        const g = window.__ZHANYUAN_DEBUG__, s = g.reset({ stage: 1 })
        const enemies = s.enemies.slice(0, 2).map((e, i) => ({ ...e, x: i ? b : a, z,
          mode: 'stun' as const, duration: 9000, hp: 1000, maxHp: 1000 }))
        const player = { ...s.player, x: 3, z: 37, mode, age: { idle: 0, light: 16, heavy: 31 }[mode], combo: 1, facing: Math.atan2(a - 3, z - 37),
          duration: { idle: 0, light: 27, heavy: 53 }[mode], lockedTarget: mode === 'idle' ? undefined : enemies[0].id }
        g.reset({ initialState: { enemies, player, token: enemies[0].id } })
        g.renderFrame()
        const points = g.frameSubjects()!, rect = document.querySelector('#world')!.getBoundingClientRect()
        g.resume()
        return enemies.map(e => ({ id: e.id, x: rect.left + points[e.id].root[0] * rect.width,
          y: rect.top + points[e.id].root[1] * rect.height }))
      }, { a, b, z, mode })
      await page.mouse.click(marks[1].x, marks[1].y)
      await page.mouse.move(marks[0].x, marks[0].y)
      await page.waitForFunction(id => {
        const s = window.__ZHANYUAN_DEBUG__.getState()
        return s.stats.lightAttackCount === 1 && s.player.lockedTarget === id &&
          s.enemies[1].struckFrame !== undefined && s.enemies[1].struckFrame >= s.frame - s.player.age
      }, marks[1].id, { timeout: 4000 })
    }
  }
})

test('F3 reports the effective held keys and L cancels an attack via live keyboard input', async () => {
  await page.evaluate(() => {
    const g = window.__ZHANYUAN_DEBUG__, s = g.reset({ stage: 1 })
    g.reset({ initialState: { player: { ...s.player, mode: 'heavy', duration: 53, stop: .11 } } })
    g.renderFrame()
    g.resume()
  })
  assert.equal(await page.locator('.probe').isVisible(), false)
  await page.keyboard.press('KeyL')
  await page.waitForFunction(() => window.__ZHANYUAN_DEBUG__.getState().stats.dodgeCount === 1)
  await page.keyboard.press('F3')
  const hud = page.locator('.combat-diagnostics')
  await hud.waitFor({ state: 'visible' })
  await page.keyboard.down('KeyA')
  await page.keyboard.down('ArrowRight')
  await page.keyboard.down('ShiftLeft')
  const keys = () => hud.innerText().then(text => text.match(/按住 ([^\n]*)/)?.[1] || '')
  await page.waitForFunction(() => document.querySelector('.combat-diagnostics div')?.textContent?.includes('按住 ArrowRight ShiftLeft'))
  assert.match(await keys(), /ArrowRight ShiftLeft/)
  for (const modifier of ['MetaLeft', 'AltLeft', 'ControlLeft']) {
    await page.keyboard.down('KeyW')
    await page.keyboard.press(modifier)
    await page.waitForFunction(() => document.querySelector('.combat-diagnostics div')?.textContent?.includes('按住 ShiftLeft\n'))
    await page.keyboard.up('KeyW')
  }
  await page.keyboard.down('KeyS')
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await page.waitForFunction(() => document.querySelector('.combat-diagnostics div')?.textContent?.includes('按住 ShiftLeft\n'))
  const text = await hud.innerText()
  for (const field of ['FPS', '坐标', '距边界', '最近输入']) assert.ok(text.includes(field))
  assert.equal(text.split('最近输入 ')[1].trim().split(/\s+/).length, 8)
  for (const key of ['KeyA', 'ArrowRight', 'KeyS', 'ShiftLeft']) await page.keyboard.up(key)
  await page.keyboard.press('F3')
  await hud.waitFor({ state: 'hidden' })
})

test('the Canvas2D fallback keeps F3 in sync through a cutscene and a return to combat', async () => {
  const flat = await browser.newPage()
  try {
    await flat.addInitScript(() => Object.defineProperty(window, 'WebGL2RenderingContext', { value: undefined }))
    observe(flat)
    await flat.goto(preview)
    await flat.waitForFunction(() => window.__ZHANYUAN_DEBUG__?.getState().ready)
    await flat.getByRole('button', { name: '自由演武' }).click()
    assert.equal(await flat.evaluate(() => window.__ZHANYUAN_DEBUG__.getState().renderer), 'Canvas2D')
    await flat.keyboard.press('F3')
    const panel = flat.locator('.combat-diagnostics')
    await panel.waitFor({ state: 'visible' })
    await flat.keyboard.down('KeyD')
    await flat.waitForFunction(() => document.querySelector('.combat-diagnostics div')?.textContent?.includes('按住 KeyD'))
    await flat.keyboard.up('KeyD')
    await flat.evaluate(() => window.__ZHANYUAN_DEBUG__.reset({ stage: 3, initialState: { phase: 'draw' } }))
    await panel.waitFor({ state: 'hidden' })
    await flat.evaluate(() => window.__ZHANYUAN_DEBUG__.reset({ stage: 1 }))
    await panel.waitFor({ state: 'visible' })
    assert.match(await panel.innerText(), /battle \/ 1/)
    await flat.keyboard.press('F3')
    await panel.waitFor({ state: 'hidden' })
  } finally {
    await flat.close()
  }
})

test('voice playback ducks the real music bus and releases in 0.4 seconds on cancellation', async () => {
  // The preceding live input, or this gesture in a filtered run, unlocks Web Audio.
  await page.keyboard.press('KeyM')
  await page.evaluate(() => {
    const g = window.__ZHANYUAN_DEBUG__
    g.reset({ stage: 3, initialState: { bossPhase: 2 } })
  })
  await page.waitForFunction(() => {
    const mix = window.__ZHANYUAN_DEBUG__.getState().audioPlayback.mix
    return mix.speaking && Math.abs(mix.music - mix.effects / 3 * .45) < .001
  })
  const levels = await page.evaluate(async () => {
    const g = window.__ZHANYUAN_DEBUG__, start = g.getState().audioPlayback.mix.music
    g.reset({ initialState: { phase: 'title' } })
    const delay = (ms: number) => new Promise(r => setTimeout(r, ms))
    await delay(180)
    const halfway = g.getState().audioPlayback.mix.music
    await delay(250)
    const end = g.getState().audioPlayback.mix
    return { start, halfway, end: end.music, normal: end.effects / 3 }
  })
  assert.ok(levels.halfway > levels.start && levels.halfway < levels.end)
  assert.ok(Math.abs(levels.end - levels.normal) < .001)
})

test('painted dialogue ducks its own detached music element and restores it after the voice stops', async () => {
  const film = await browser.newPage()
  try {
    await film.addInitScript(() => {
      const media: HTMLAudioElement[] = []
      Object.assign(window, { filmTestAudio: media })
      window.Audio = new Proxy(window.Audio, {
        construct(target, args) {
          const el: HTMLAudioElement = Reflect.construct(target, args)
          media.push(el)
          return el
        }
      })
    })
    observe(film)
    const cast = await fetch(new URL('/assets/presentation.json', preview)).then(r => r.json())
    cast.cutscenes = {}
    await film.route('**/assets/presentation.json', r => r.fulfill({ json: cast }))
    await film.goto(preview)
    await film.getByRole('button', { name: '点击踏入山门' }).click()
    await film.waitForFunction(() => {
      const media: HTMLAudioElement[] = Reflect.get(window, 'filmTestAudio')
      return media.some(el => el.loop && Math.abs(el.volume - 0.19 * .45) < .001) &&
        media.some(el => el.src.includes('/voice/m_intro_1') && !el.paused)
    })
    await film.evaluate(() => {
      const media: HTMLAudioElement[] = Reflect.get(window, 'filmTestAudio')
      media.find(el => el.src.includes('/voice/m_intro_1') && !el.paused)!.pause()
    })
    await film.waitForFunction(() => {
      const media: HTMLAudioElement[] = Reflect.get(window, 'filmTestAudio')
      return media.some(el => el.loop && !el.paused && Math.abs(el.volume - .19) < .001)
    }, undefined, { timeout: 1000 })
    await film.keyboard.press('Space')
    await film.waitForFunction(() => !window.__ZHANYUAN_DEBUG__.getState().cinematicVideo)
    // A refreshed cast must use its new URL for the same speaker and line.
    const take = new URL(cast.audio.voice.b1_intro, preview)
    take.searchParams.set('take', 'bridge')
    cast.audio.voice.b1_intro = take.href
    await film.evaluate(() => {
      const d = window.__ZHANYUAN_DEBUG__, s = d.reset({ stage: 2 })
      d.reset({ stage: 2, initialState: { player: { ...s.player, z: 12 }, brothers: { ...s.brothers!, intro: false } } })
      d.resume()
    })
    await film.waitForFunction(url => Reflect.get(window, 'filmTestAudio').some((el: HTMLAudioElement) =>
      el.src === url && !el.paused && el.currentTime > .1), take.href)
    await film.waitForFunction(() => Reflect.get(window, 'filmTestAudio').some((el: HTMLAudioElement) =>
      el.loop && !el.paused && el.src.includes('bgm_brothers') && Math.abs(el.volume - .19 * .45) < .001),
    undefined, { timeout: 1200 })
  } finally {
    await film.close()
  }
})

test('six completed trials retain no DOM, listener or WebGL resources at the same victory checkpoint', async () => {
  const cdp = await page.context().newCDPSession(page)
  await page.addScriptTag({ content: 'window.trialInput = ' + duelist.toString() })
  const souls = ['寒霜凝成冰莲', '九霄连锁雷霆'].map(localSoul)
  const finish = await page.evaluate(souls => {
    const s = window.__ZHANYUAN_DEBUG__.reset({ stage: 3, seed: 73 })
    return { ...s, phase: 'victory' as const, lastVerdict: s.ai, souls, history: [s.stats, s.stats, s.stats] }
  }, souls)
  let baseline: Record<string, number> | undefined
  for (let round = 0; round <= 6; round++) {
    // Restore identical AI memory each time. A different final attack can legitimately
    // leave a different notice text node in the combat HUD under the victory screen.
    await page.evaluate(finish => {
      const d = window.__ZHANYUAN_DEBUG__
      d.reset({ stage: 3, seed: 73, initialState: finish })
      d.renderFrame()
    }, finish)
    await page.locator('[data-act=trial]').click()
    const phase = await page.evaluate(() => {
      const d = window.__ZHANYUAN_DEBUG__
      let s = d.step(916)
      for (let i = 0; i < 14000 && s.phase === 'battle'; i += 4) {
        const input = Reflect.get(window, 'trialInput')(s)
        if (Math.hypot(s.master.x - s.player.x, s.master.z - s.player.z) < 3.1 &&
            s.energy >= 85 && s.soulCooldowns[2] === 0) input.ult = true
        s = d.step(4, input)
        if (i % 96 === 0 || input.ult || input.q || input.e) d.renderFrame()
      }
      if (s.phase === 'ending') s = d.step(575)
      d.renderFrame()
      return s.phase
    })
    assert.equal(phase, 'victory')
    await page.waitForFunction(() => !!window.__ZHANYUAN_DEBUG__.getState().lastVerdict)
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
    await cdp.send('HeapProfiler.collectGarbage')
    const { nodes, jsEventListeners } = await cdp.send('Memory.getDOMCounters')
    const resources = await page.evaluate(() => {
      const c = window.__ZHANYUAN_DEBUG__.getState().camera!
      return { elements: document.querySelectorAll('*').length, geometries: c.geometries,
        textures: c.textures, programs: c.programs!, slots: c.arts.slots }
    })
    const counts = { ...resources, nodes, jsEventListeners }
    baseline ??= counts
    for (const [key, value] of Object.entries(counts))
      assert.ok(value <= baseline[key], 'round ' + round + ': ' + key + ' ' + value + ' > ' + baseline[key])
    if (round === 6) console.log(JSON.stringify({ baseline, afterSix: counts }))
  }
})
