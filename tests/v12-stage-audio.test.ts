import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { createServer as httpServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, afterEach, before, beforeEach, test } from 'node:test'
import { chromium, type Browser, type Page } from 'playwright'
import { createServer, type ViteDevServer } from 'vite'
import type { AudioDirector } from '../src/sound.ts'
import type { Effect, Phase, Stage, World } from '../src/types.ts'

type Bed = { source: AudioBufferSourceNode; gain: GainNode }
type Take = {
  pcm: AudioBuffer
  nodes: number
  leaked: string[]
  voices: { node: string; hz: number[]; at: number }[]
}
type Spectrum = { rms: number; side: number; balance: number; centroid: number; bands: Record<number, number> }
declare global {
  interface Window {
    audioLab: {
      director: AudioDirector
      world(stage: Stage, phase?: Phase): World
      bed(s: World): Promise<Bed>
      record(s: World, effect: Partial<Effect> & { type: string }): Promise<Take>
      measure(pcm: AudioBuffer, start: number, end: number, frequencies?: number[]): Promise<Spectrum>
    }
  }
}
let vite: ViteDevServer, http: Server, browser: Browser, page: Page, cache: string, origin: string
const errors: string[] = []
before(async () => {
  cache = await mkdtemp(join(tmpdir(), 'zhanyuan-stage-audio-'))
  http = httpServer((req, res) => {
    if (req.url !== '/audio-fixture') return vite.middlewares(req, res)
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.end('<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><script type="module" src="/@vite/client"></script><div id="interface"></div>')
  })
  vite = await createServer({ cacheDir: cache, logLevel: 'error',
    server: { middlewareMode: true, port: 0, strictPort: false, hmr: { server: http }, watch: null,
      fs: { allow: [process.cwd(), await realpath('node_modules'), cache] } } })
  await new Promise<void>((resolve, reject) => http.once('error', reject).listen(0, '127.0.0.1', resolve))
  origin = 'http://127.0.0.1:' + (http.address() as AddressInfo).port
  browser = await chromium.launch({ headless: true,
    channel: process.env.CHROME_CHANNEL || (process.platform === 'darwin' ? 'chrome' : undefined),
    args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] })
})
after(async () => {
  try { await browser?.close() } finally {
    await vite?.close()
    if (http?.listening) await new Promise<void>(resolve => http.close(() => resolve()))
    if (cache) await rm(cache, { recursive: true, force: true })
  }
})
beforeEach(async () => {
  page = await browser.newPage()
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
  await page.goto(origin + '/audio-fixture')
  await page.evaluate(async () => {
    const [{ AudioDirector }, { Combat }] = await Promise.all([import('/src/sound.ts'), import('/src/combat.ts')])
    // Fix the noise realization for repeatable band measurements with the browser's native audio clock.
    let seed = 7319
    Math.random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 4294967296
    }
    const director = new AudioDirector(), combat = new Combat()
    await Reflect.get(director, 'loadTask')
    director.unlock()
    const live: AudioContext = Reflect.get(director, 'ctx'), effects: GainNode = Reflect.get(director, 'effects')
    await live.resume()
    await Promise.all(Reflect.get(director, 'samples').values())
    const tick = () => new Promise(resolve => setTimeout(resolve, 0))
    async function bed(s: World): Promise<Bed> {
      director.update(s, false, true)
      await Promise.all(Reflect.get(director, 'weatherBuffers').values())
      return Reflect.get(director, 'ambience')
    }
    // Keep the real weather and music running. Print only the next gameplay event to an isolated stereo take.
    async function record(s: World, effect: Partial<Effect> & { type: string }): Promise<Take> {
      await bed(s)
      const ctx = new OfflineAudioContext(2, 24000 * 3, 24000), bus = ctx.createGain()
      bus.connect(ctx.destination)
      const made = new Set<AudioNode>(), edges = new Set<AudioNode>(), params = new Map<AudioParam, number[][]>()
      const connect = AudioNode.prototype.connect, disconnect = AudioNode.prototype.disconnect
      const set = AudioParam.prototype.setValueAtTime, ramp = AudioParam.prototype.exponentialRampToValueAtTime
      const log = (original: typeof set) => function(this: AudioParam, value: number, at: number) {
        const marks = params.get(this) ?? []
        marks.push([value, at])
        params.set(this, marks)
        return original.call(this, value, at)
      }
      try {
        AudioNode.prototype.connect = function (...args) {
          if (this.context === ctx) { made.add(this); edges.add(this) }
          return Reflect.apply(connect, this, args)
        } as typeof connect
        AudioNode.prototype.disconnect = function (...args) {
          edges.delete(this)
          return Reflect.apply(disconnect, this, args)
        }
        AudioParam.prototype.setValueAtTime = log(set)
        AudioParam.prototype.exponentialRampToValueAtTime = log(ramp)
        Reflect.set(director, 'ctx', ctx)
        Reflect.set(director, 'effects', bus)
        s.effects = [{ id: ++s.serial, age: 0, life: 60, angle: 0, hue: 43, size: 1,
          x: s.player.x, z: s.player.z, owner: s.player.id, ...effect }]
        director.update(s, true, true)
        director.update(s, true, true) // The next display frame still contains the same simulation event.
        await tick()
        const pcm = await ctx.startRendering()
        await tick()
        const voices = [...made].flatMap(n => {
          if (!(n instanceof OscillatorNode || n instanceof BiquadFilterNode)) return []
          const marks = params.get(n.frequency)!
          return [{ node: n.constructor.name, hz: marks.map(m => m[0]), at: marks[0][1] }]
        })
        return { pcm, nodes: made.size, leaked: [...edges].map(n => n.constructor.name), voices }
      } finally {
        Reflect.set(director, 'ctx', live)
        Reflect.set(director, 'effects', effects)
        AudioNode.prototype.connect = connect
        AudioNode.prototype.disconnect = disconnect
        AudioParam.prototype.setValueAtTime = set
        AudioParam.prototype.exponentialRampToValueAtTime = ramp
        bus.disconnect()
      }
    }
    // Measure RMS in parallel narrow bands of the rendered PCM, independent of the synthesis parameters.
    async function measure(pcm: AudioBuffer, start: number, end: number, frequencies = [70, 180, 390, 900, 1800, 3600, 6500]) {
      const count = Math.round((end - start) * pcm.sampleRate)
      const ctx = new OfflineAudioContext(frequencies.length, count, pcm.sampleRate)
      const source = ctx.createBufferSource(), merger = ctx.createChannelMerger(frequencies.length)
      source.buffer = pcm
      const filters = frequencies.map((hz, index) => {
        const band = ctx.createBiquadFilter()
        band.type = 'bandpass'
        band.Q.value = 5
        band.frequency.value = hz
        source.connect(band).connect(merger, 0, index)
        return band
      })
      merger.connect(ctx.destination)
      source.start(0, start)
      const filtered = await ctx.startRendering(), bands: Record<number, number> = {}
      source.disconnect()
      filters.forEach(filter => filter.disconnect())
      merger.disconnect()
      let total = 0, moment = 0
      frequencies.forEach((hz, i) => {
        const power = filtered.getChannelData(i).reduce((sum, v) => sum + v * v, 0) / count
        bands[hz] = Math.sqrt(power)
        total += power
        moment += hz * power
      })
      const left = pcm.getChannelData(0), right = pcm.getChannelData(1), offset = Math.round(start * pcm.sampleRate)
      let leftPower = 0, rightPower = 0, side = 0
      for (let i = offset; i < offset + count; i++) {
        leftPower += left[i] ** 2
        rightPower += right[i] ** 2
        side += (left[i] - right[i]) ** 2
      }
      const power = leftPower + rightPower
      return { rms: Math.sqrt(power / (2 * count)), side: Math.sqrt(side / (power || 1)),
        balance: (rightPower - leftPower) / (power || 1), centroid: moment / (total || 1), bands }
    }
    window.audioLab = { director, world: (stage, phase = 'battle') => combat.reset({ stage, initialState: { phase } }),
      bed, record, measure }
  })
})
afterEach(async () => {
  await page?.close()
  assert.deepEqual(errors.splice(0), [])
})

test('松雪、桥链、檐雨和晨钟在真实循环中分频，过场与重开回收退场声部', async () => {
  const a = await page.evaluate(async () => {
    const { world, director, bed, measure } = window.audioLab
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
    const released = new Set<AudioNode>(), disconnect = AudioNode.prototype.disconnect
    AudioNode.prototype.disconnect = function (...args) { released.add(this); return Reflect.apply(disconnect, this, args) }
    try {
      const snow = await bed(world(1)), bridge = await bed(world(2)), storm = await bed(world(3))
      const frequencies = [70, 294, 392, 588, 1470, 2335, 4200]
      const read = (b: Bed, at: number, end: number) => measure(b.source.buffer!, at, end, frequencies)
      await wait(1000)
      const dawn = await bed(world(3, 'ending'))
      await wait(400)
      const crossfade = [storm.gain.gain.value, dawn.gain.gain.value]
      const continuous = dawn === await bed(world(3, 'victory'))
      const [pines, chain, rain, bell] = await Promise.all([
        read(snow, 2.89, 3.4), read(bridge, 1.02, 1.23), read(storm, 1.10, 1.55), read(dawn, .31, .82)
      ])
      director.reset()
      await wait(620)
      const retired = [snow, bridge, storm, dawn].every(b => released.has(b.source) && released.has(b.gain))
      // Rapid state changes during a cached render must never revive the superseded scene.
      director.update(world(1), false, true)
      director.update(world(2), false, true)
      director.cinema(true)
      await wait(30)
      const cinemaQuiet = !Reflect.get(director, 'ambience')
      director.cinema(false)
      const pausedBed = await bed(world(2))
      const ctx: AudioContext = Reflect.get(director, 'ctx')
      await ctx.suspend()
      director.reset()
      return { pines, chain, rain, bell, crossfade, continuous, retired, cinemaQuiet,
        pausedRelease: released.has(pausedBed.source) && released.has(pausedBed.gain) }
    } finally { AudioNode.prototype.disconnect = disconnect }
  })
  assert.ok(a.continuous && a.retired && a.cinemaQuiet && a.pausedRelease)
  assert.ok(a.crossfade.every(level => level > .12 && level < .88))
  for (const s of [a.pines, a.chain, a.rain, a.bell]) assert.ok(s.rms > .002)
  assert.ok(a.pines.bands[294] > a.pines.bands[392] * 1.6, JSON.stringify(a.pines))
  assert.ok(a.chain.bands[1470] > a.pines.bands[1470] * 2 && a.chain.bands[2335] > a.bell.bands[2335] * 3, JSON.stringify(a))
  assert.ok(a.rain.bands[4200] > Math.max(a.pines.bands[4200], a.chain.bands[4200], a.bell.bands[4200]) * 2)
  assert.ok(a.rain.bands[70] > a.pines.bands[70] * 2 && a.bell.bands[392] > a.rain.bands[392] * 4)
  assert.ok(a.bell.bands[588] > a.pines.bands[588] * 3)
})

test('同一脚步在雪中、石拱、湿青石和破晓石阶各有独立的瞬态与实测频谱', async () => {
  const steps = await page.evaluate(async () => {
    const { world, record, measure } = window.audioLab
    const result = []
    for (const [stage, phase] of [[1, 'battle'], [2, 'battle'], [3, 'battle'], [3, 'ending']] as const) {
      const take = await record(world(stage, phase), { type: 'footprint', z: 37, force: .16 })
      result.push({ voices: take.voices.flatMap(n => n.hz), sound: await measure(take.pcm, 0, .13), leaked: take.leaked })
    }
    return result
  })
  for (const [i, required] of [[1850, 2600], [1280, 210], [3200, 4800, 175], [308, 910]].entries()) {
    assert.ok(required.every(hz => steps[i].voices.includes(hz)))
    assert.ok(steps[i].sound.rms > .002)
    assert.deepEqual(steps[i].leaked, [])
  }
  const [snow, stone, wet, dawn] = steps.map(s => s.sound)
  assert.ok(snow.centroid > stone.centroid * 2 && wet.bands[3600] > snow.bands[3600] * 1.5)
  assert.ok(stone.bands[180] > snow.bands[180] * 4 && dawn.bands[390] > wet.bands[390] * 1.5)
})

test('沿攻击者与受击者 ID 发声，铜腔三泛音、重刀、快刀与两阶段风雷断剑可分辨', async t => {
  const a = await page.evaluate(async () => {
    const { world, record, measure } = window.audioLab
    const trail = world(1), bridge = world(2), hall = world(3)
    const all: Take[] = []
    const strike = async (s: World, fx: Partial<Effect> & { type: string }) => {
      const take = await record(s, fx)
      all.push(take)
      return take.pcm
    }
    const bronzeId = trail.enemies.find(e => e.kind === 'sentinel')!.id
    const elderId = bridge.enemies.find(e => e.kind === 'elder')!.id, swiftId = bridge.enemies.find(e => e.kind === 'swift')!.id
    const bronze = []
    for (const type of ['bladeImpact', 'hit']) {
      const pcm = await strike(trail, { type, owner: bronzeId, source: trail.player.id })
      bronze.push(await measure(pcm, .012, .19, [330, 415, 545, 695, 890, 1080]))
    }
    const bearing = await strike(trail, { type: 'enemySlash', owner: bronzeId })
    const heavy = await strike(bridge, { type: 'enemySlash', owner: elderId })
    const fast = await strike(bridge, { type: 'enemySlash', source: swiftId, owner: elderId })
    const iron = await strike(bridge, { type: 'bladeImpact', owner: elderId, source: bridge.player.id })
    const lightArmor = await strike(bridge, { type: 'hit', owner: bridge.player.id, target: swiftId })
    bridge.player.facing = Math.PI
    const lateral = []
    for (const side of [-1, 1]) {
      Object.assign(bridge.enemies.find(e => e.id === elderId)!, { x: bridge.player.x + side * 3, z: bridge.player.z })
      lateral.push((await measure(await strike(bridge, { type: 'enemySlash', owner: elderId }), 0, .20)).balance)
    }
    const master = hall.enemies[0].id
    const phase1 = await strike(hall, { type: 'enemySlash', owner: master })
    hall.bossPhase = 2
    const phase2 = await strike(hall, { type: 'swordWave', owner: master })
    const gold = await strike(hall, { type: 'bladeImpact', owner: master })
    const student = await strike(trail, { type: 'bladeImpact', owner: trail.player.id, source: bronzeId })
    return { bronze, bearing: await measure(bearing, 0, .20), heavy: await measure(heavy, 0, .19),
      fast: await measure(fast, 0, .12), iron: await measure(iron, 0, .12), lightArmor: await measure(lightArmor, 0, .12),
      gold: await measure(gold, 0, .14), phase1: await measure(phase1, .02, .27), phase2: await measure(phase2, .02, .27),
      lateral, student: all.at(-1)!.voices, studentSound: await measure(student, 0, .8), leaks: all.flatMap(take => take.leaked) }
  })
  for (const metal of a.bronze) {
    for (const [peak, gap] of [[330, 415], [545, 695], [890, 1080]])
      assert.ok(metal.bands[peak] > metal.bands[gap] * 1.6, JSON.stringify(metal))
  }
  assert.ok(a.bearing.rms > .01 && a.gold.rms > .01)
  assert.ok(a.fast.centroid > a.heavy.centroid * 8 && a.fast.rms > .013, JSON.stringify([a.heavy, a.fast]))
  assert.ok(a.iron.bands[180] > a.lightArmor.bands[180] * 2)
  assert.ok(a.lateral[0] < -.50 && a.lateral[1] > .50)
  assert.ok(a.phase1.bands[70] > .015 && a.phase1.bands[3600] > .002, JSON.stringify(a.phase1))
  assert.ok(a.phase2.rms > a.phase1.rms * 1.20 && a.phase2.bands[6500] > a.phase1.bands[6500] * 1.3, JSON.stringify([a.phase1, a.phase2]))
  assert.deepEqual(a.student, []) // An enemy attacker never gives the student a bronze shell.
  assert.ok(a.studentSound.rms > .002)
  assert.deepEqual(a.leaks, [])
  t.diagnostic('重阔刀 / 快唐刀实测频带能量重心 ' + Math.round(a.heavy.centroid) + ' / ' + Math.round(a.fast.centroid) + ' Hz')
})

test('六式刀魂分别输出立体声波形、指定音高与节奏，所有一次性音频节点均自动断开', async () => {
  const casts = await page.evaluate(async () => {
    const { world, record, measure } = window.audioLab, state = world(1)
    const result = []
    for (const type of ['wave_triple', 'frost_nova', 'thunder_chain', 'vortex_pull', 'meteor_cleave', 'phantom_clone']) {
      const take = await record(state, { type })
      const slices = []
      for (const [start, end] of [[0, .10], [.10, .22], [.22, .36], [.36, .5], [.5, .7]])
        slices.push(await measure(take.pcm, start, end))
      result.push({ type, slices, tones: take.voices.filter(n => n.node === 'OscillatorNode'),
        bands: take.voices.filter(n => n.node === 'BiquadFilterNode'), nodes: take.nodes, leaked: take.leaked })
    }
    return result
  })
  for (const { slices, type, nodes, leaked } of casts) {
    assert.ok(nodes >= 8 && slices.some(t => t.rms > .02 && t.side > .10), type)
    assert.deepEqual(leaked, [], type)
  }
  const [wave, frost, thunder, vortex, meteor, phantom] = casts
  assert.deepEqual(wave.tones.map(n => Math.round(n.at * 1000)), [0, 62, 124])
  assert.ok(wave.tones[2].hz[0] > wave.tones[1].hz[0] && wave.tones[1].hz[0] > wave.tones[0].hz[0])
  assert.ok(frost.slices[1].bands[3600] > .012 && frost.slices[1].centroid > wave.slices[1].centroid * 1.4)
  assert.ok(thunder.bands.filter(n => n.hz[0] >= 5000).length >= 4 && thunder.slices[2].bands[70] > .01)
  assert.deepEqual(vortex.tones.slice(0, 2).map(n => n.hz), [[155, 44], [159, 45]])
  assert.ok(vortex.slices[3].rms > vortex.slices[0].rms * 3)
  assert.deepEqual(meteor.tones[0].hz, [980, 140])
  assert.ok(meteor.slices[3].bands[70] > meteor.slices[0].bands[70] * 4)
  assert.ok(phantom.slices[3].bands[6500] > phantom.slices[2].bands[6500] * 4)
  // Compare normalized time × frequency energy. Changing only volume or the noise seed cannot satisfy this.
  const fingerprints = casts.map(cast => {
    const values = cast.slices.flatMap(slice => Object.values(slice.bands).map(v => v * v))
    const sum = values.reduce((a, b) => a + b, 0)
    return values.map(v => v / sum)
  })
  for (let i = 0; i < casts.length; i++) for (let j = 0; j < i; j++) {
    const difference = fingerprints[i].reduce((sum, v, k) => sum + Math.abs(v - fingerprints[j][k]), 0) / 2
    assert.ok(difference > .30, casts[i].type + ' / ' + casts[j].type + ' ' + difference)
  }
})

test('四首配乐按指定起播点淡入（古道与宗师从零、断桥18秒、探索28%），回到同曲续播，换源重新选段', async t => {
  const result = await page.evaluate(async () => {
    const { director, world, bed } = window.audioLab, ctx: AudioContext = Reflect.get(director, 'ctx')
    const loops: Map<string, { element: HTMLAudioElement; gain: GainNode }> = Reflect.get(director, 'loops')
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
    const waitFor = async (ready: () => boolean) => {
      const until = performance.now() + 6000
      while (!ready()) { if (performance.now() > until) throw Error('media clock stalled'); await wait(10) }
    }
    const trail = world(1)
    trail.enemies.forEach(e => { e.z = trail.player.z + 30 })
    const tracks = []
    for (const name of ['explore', 'combat', 'brothers', 'boss']) {
      if (name === 'combat') Object.assign(trail.enemies[0], { x: trail.player.x, z: trail.player.z + 1 })
      const weather = await bed(name === 'brothers' ? world(2) : name === 'boss' ? world(3) : trail)
      const { element, gain } = loops.get(name)!
      const meter = ctx.createAnalyser(), air = ctx.createAnalyser()
      meter.fftSize = air.fftSize = 16384
      gain.connect(meter)
      weather.gain.connect(air)
      await waitFor(() => !element.paused && element.currentTime > .03 && !element.seeking && gain.gain.value > .015)
      const at = element.currentTime, entry = gain.gain.value, start = ctx.currentTime
      await wait(270)
      const rising = gain.gain.value, elapsed = ctx.currentTime - start
      await wait(500)
      const pcm = new Float32Array(meter.fftSize)
      meter.getFloatTimeDomainData(pcm)
      const peak = pcm.reduce((p, v) => Math.max(p, Math.abs(v)), 0)
      const rms = () => Math.sqrt(pcm.reduce((sum, v) => sum + v * v, 0) / pcm.length)
      const scoreRms = rms() * director.evidence().mix.music
      air.getFloatTimeDomainData(pcm)
      const weatherRms = rms() * director.evidence().mix.effects
      gain.disconnect(meter)
      weather.gain.disconnect(air)
      const full = gain.gain.value, fadeSeconds = elapsed * full / (rising - entry)
      tracks.push({ name, at, duration: element.duration, entry, rising, full, fadeSeconds, peak, scoreRms, weatherRms })
    }
    const { element } = loops.get('explore')!
    const saved = element.duration * .63
    element.currentTime = saved
    trail.enemies.forEach(e => { e.z = trail.player.z + 30 })
    director.update(trail, false, true)
    await waitFor(() => !element.paused && element.currentTime > saved + .05)
    const resumed = element.currentTime
    const cast = await fetch('/assets/presentation.json').then(r => r.json())
    const original = new URL(cast.audio.music.bgm_explore, location.origin)
    original.searchParams.set('take', 'second')
    const change = (url: string) => {
      director.overrides({ ...cast, audio: { ...cast.audio, music: { bgm_explore: url } } })
      director.update(trail, false, true)
    }
    change(original.href)
    await waitFor(() => element.currentSrc === original.href && !element.seeking && element.currentTime > 1)
    const replacement = element.currentTime
    const shortURL = new URL(cast.audio.sfx.hit_flesh_armor, location.origin).href
    change(shortURL)
    await waitFor(() => element.currentSrc === shortURL && element.duration < 32 && element.currentTime > .025)
    return { tracks, saved, resumed, replacement, short: element.currentTime }
  })
  for (const track of result.tracks) {
    const expectedAt = track.name === 'explore' ? track.duration * .28 : track.name === 'brothers' ? 18 : 0
    assert.ok(track.duration > 32 && Math.abs(track.at - expectedAt) < .65, JSON.stringify(track))
    assert.ok(track.entry < track.rising && track.rising < track.full && track.peak > .003, JSON.stringify(track))
    assert.ok(Math.abs(track.fadeSeconds - .75) < .035, JSON.stringify(track))
    assert.ok(track.scoreRms > track.weatherRms * 1.25, JSON.stringify(track))
  }
  assert.ok(Math.abs(result.resumed - result.saved) < .5)
  assert.ok(Math.abs(result.replacement - result.tracks[0].duration * .28) < .50 && result.short < .30)
  t.diagnostic(result.tracks.map(t => t.name + ' ' + t.at.toFixed(2) + ' 秒，配乐高于环境声 ' +
    (20 * Math.log10(t.scoreRms / t.weatherRms)).toFixed(1) + ' dB').join(' / '))
})
