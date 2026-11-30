import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import sharp from 'sharp'
import { preview } from 'vite'
import { groundY } from '../src/route.ts'

// Run after npm run build. The review lens only frames the existing game camera.
const output = '/tmp/v81-mist-dash-strip.png'
const shots = [
  { name: '左闪', input: { x: -1, z: 0 }, x: 3.1, z: 38, side: 1 },
  { name: '前闪', input: { x: 0, z: -1 }, x: 1.9, z: 41, side: -1, drawn: true },
  { name: '后闪', input: { x: 0, z: 1 }, x: 1.5, z: 38, side: 1 },
  { name: '踏隙 · 极限闪避', input: { x: .80, z: -.60 }, x: 3, z: 37, drawn: true, perfect: true }
]
const server = await preview({ configFile: false, logLevel: 'error', preview: { host: '127.0.0.1', port: 0, strictPort: true } })
let browser
const strips = []
try {
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || (process.platform === 'darwin' ? 'chrome' : undefined),
    args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : [] })
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error' && /shader|webgl/i.test(m.text())) errors.push(m.text()) })
  await page.addInitScript(() => {
    const tools = window.__THREE_DEVTOOLS__ = new EventTarget()
    tools.addEventListener('observe', ({ detail }) => {
      if (!detail.isScene) return
      detail.onBeforeRender = (_r, scene, camera) => {
        if (!camera.isPerspectiveCamera || !scene.getObjectByProperty('isSkinnedMesh',true)) return
        window.reviewCamera = camera
        const lookAt = camera.lookAt
        camera.lookAt = function (...args) {
          const lens = window.reviewLens
          if (!lens) return lookAt.apply(this, args)
          this.position.fromArray(lens.eye)
          this.fov = lens.fov
          this.updateProjectionMatrix()
          return lookAt.call(this, ...lens.at)
        }
        detail.onBeforeRender = () => {}
      }
    })
  })
  await page.goto(server.resolvedUrls.local[0])
  await page.waitForFunction(() => window.__ZHANYUAN_DEBUG__?.getState().ready, null, { timeout: 120000 })
  for (const shot of shots) {
    await page.evaluate(shot => {
      const d = window.__ZHANYUAN_DEBUG__, s = d.reset({ stage: 1, seed: 73 })
      window.reviewLens = null
      const foes = shot.perfect ? [{ ...s.enemies[0], x: shot.x, z: shot.z-1.45, facing: 0,
        mode: 'windup', tactic: 0, age: 17, duration: 36, cooldown: 800 }] : []
      d.reset({ stage: 1, seed: 73, initialState: { player: { ...s.player, x: shot.x, z: shot.z, facing: Math.PI },
        enemies: foes, token: foes[0]?.id || '', effects: [] } })
      d.setReviewHUD(false)
      d.setCaptureResolution()
      d.setCameraPreset('combat')
      for (let i = 0; i < 16; i++) {
        d.step(1, shot.drawn ? { parryPressed: !i, guard: true } : {})
        d.renderFrame()
      }
    }, shot)
    const frames = []
    for (let age = 0; age < 20; age++) {
      const state = await page.evaluate(({ age, input }) => {
        const d = window.__ZHANYUAN_DEBUG__, s = d.step(1, age ? {} : { ...input, dodge: true })
        const echo = s.effects.find(e => e.type === 'perfectDodge')
        if (echo?.age === 3) d.setReviewHUD(true)
        return { x: s.player.x, z: s.player.z, age: s.player.age, mode: s.player.mode, hp: s.player.hp,
          cue: s.highlight?.kind, notice: s.notice, echoAge: echo?.age,
          feedback: document.getElementById('notice')?.textContent, strike: s.enemies[0]?.mode }
      }, { age, input: shot.input })
      assert.equal(state.mode, 'dodge')
      assert.equal(state.age, age)
      const dx = state.x - shot.x, dz = state.z - shot.z, distance = Math.hypot(dx, dz)
      const x = shot.x + .56 * dx, z = shot.z + .56 * dz
      const height = groundY(x, z) + .83, boom = (3.07 + distance*.25) * (shot.side ?? 1)
      const lens = { at: [x, height, z], eye: [x + shot.input.z*boom + shot.input.x*1.13,
        height + .68, z - shot.input.x*boom + shot.input.z*1.13], fov: 37 }
      const eye = await page.evaluate(lens => {
        window.reviewLens = lens
        window.__ZHANYUAN_DEBUG__.renderFrame()
        return window.reviewCamera?.position.toArray()
      }, shot.perfect ? null : lens)
      if (!shot.perfect) assert.deepEqual(eye, lens.eye, 'framed game camera')
      const image = await page.screenshot({ type: 'jpeg', quality: 96 })
      frames.push({ image, ...state })
    }
    strips.push(frames)
  }
  assert.deepEqual(errors, [])
} finally {
  try { await browser?.close() } finally { await server.close() }
}

const perfect = strips[3].find(f => f.echoAge === 0 && f.cue === 'dodge' && f.strike === 'strike')
const pulse = strips[3].find(f => f.echoAge === 3)
assert.ok(perfect && /极限闪避/.test(perfect.notice))
assert.ok(pulse && pulse.feedback === '闪避成功' && pulse.hp === strips[3][0].hp)
const tileW = 640, tileH = 360, gap = 8, margin = 32
const width = 2*margin + 8*tileW + 7*gap, layers = []
const label = (text, x, y, size, color = '#c9d9dc') => {
  const height = size + 16
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + (width-x) + '" height="' + height +
    '"><text x="0" y="' + size + '" fill="' + color + '" font-family="PingFang SC, sans-serif" font-size="' +
    size + '">' + text + '</text></svg>'
  layers.push({ input: Buffer.from(svg), left: x, top: y })
}
let y = 22
label('斩渊 · 断刃关     踏雾瞬步', margin, y, 50)
y += 82
const largeW = Math.floor((width-2*margin-2*gap)/3), largeH = Math.round(largeW*9/16)
const captions = ['前闪 · 持刀穿风', perfect.notice, '金色脉冲 · 实战提示']
for (const [i, still] of [strips[1][6], perfect, pulse].entries()) {
  const x = margin + i*(largeW+gap)
  label(captions[i] + '    /    F' + String(still.age).padStart(2,'0'), x, y, 32, '#cfb688')
  layers.push({ input: await sharp(still.image).resize(largeW,largeH).toBuffer(), left: x, top: y+54 })
}
y += largeH + 82
for (const [i, shot] of shots.slice(0,3).entries()) {
  label(shot.name + '    /    ' + (shot.drawn ? '持刀' : '背刀') + '     ·     60 Hz', margin, y, 36)
  y += 62
  for (const first of [0,4,12]) {
    for (let j = 0; j < 8; j++) {
      const frame = first + j, x = margin + j*(tileW+gap)
      layers.push({ input: await sharp(strips[i][frame].image).resize(tileW,tileH).toBuffer(), left: x, top: y })
      label('F' + String(frame).padStart(2,'0') + '   ·   ' + Math.round(frame*1000/60) + ' ms',
        x, y+tileH+3, 21, [2,6,14].includes(frame) ? '#ebca8d' : '#92aaae')
    }
    y += tileH + 49
  }
  y += 12
}
await sharp({ create: { width, height: y+margin, channels: 3, background: '#10191e' } })
  .composite(layers).png().toFile(output)
console.log(output, width + '×' + (y+margin), 'perfect dodge on simulation age', perfect.age)
