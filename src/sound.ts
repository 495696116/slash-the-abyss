import { presentationReady, type Presentation } from './cutscenes'
import { dialogue, dialogueMix, perilous, speaker } from './beats'
import { brotherCalls } from './brothers'
import { catalog, type AssetMap } from './library'
import { bridgeSouth } from './route'
import type { Effect, World } from './types'
type VoiceLine = { id: string; text: string; role: string }
type Loop = { element: HTMLAudioElement; gain: GainNode; pauseTimer?: number }
const effectsGain = 0.86
const musicGain = effectsGain / 3
const confirmationGain = .62
// The score's fader, through the music bus, sits at 35% of a full confirmation.
const scoreLevel = confirmationGain * 1.05
const impactLevel = .56
// Each partial has its own decay so the struck metal loses its bright edge before the body stops ringing.
function partial(ctx: BaseAudioContext, out: AudioNode, when: number, hz: number, level: number,
  duration: number, endHz = hz, attack = .005) {
  const tone = ctx.createOscillator(), gain = ctx.createGain()
  tone.frequency.setValueAtTime(hz, when)
  if (hz !== endHz) tone.frequency.exponentialRampToValueAtTime(endHz, when + duration * .82)
  gain.gain.setValueAtTime(0, when)
  gain.gain.linearRampToValueAtTime(level, when + attack)
  gain.gain.exponentialRampToValueAtTime(.0001, when + duration)
  tone.connect(gain).connect(out)
  tone.onended = () => { tone.disconnect(); gain.disconnect() }
  tone.start(when)
  tone.stop(when + duration)
}
function grit(ctx: BaseAudioContext, out: AudioNode, noise: AudioBuffer, when: number, hz: number,
  endHz: number, level: number, duration: number, attack: number, q: number) {
  const source = ctx.createBufferSource(), band = ctx.createBiquadFilter(), gain = ctx.createGain()
  source.buffer = noise
  band.type = 'bandpass'
  band.Q.value = q
  band.frequency.setValueAtTime(hz, when)
  if (endHz !== hz) band.frequency.exponentialRampToValueAtTime(endHz, when + duration)
  gain.gain.setValueAtTime(0, when)
  gain.gain.linearRampToValueAtTime(level, when + attack)
  gain.gain.exponentialRampToValueAtTime(.0001, when + duration)
  source.connect(band).connect(gain).connect(out)
  source.onended = () => { source.disconnect(); band.disconnect(); gain.disconnect() }
  source.start(when, Math.random() * (noise.duration - duration), duration)
}
function parryRing(ctx: BaseAudioContext, bus: AudioNode, noise: AudioBuffer, now: number) {
  partial(ctx, bus, now, 88, .21, .090, 42, .003)
  grit(ctx, bus, noise, now, 2800, 2800, .17, .035, .002, 2.8)
  // A pair of freely decaying modes lets the edge ring after the scrape has stopped.
  partial(ctx, bus, now, 2340, .12, .420, 2340, .002)
  partial(ctx, bus, now, 3510, .064, .408, 3510, .003)
}
function clangPair(ctx: BaseAudioContext, bus: AudioNode, buffer: AudioBuffer, when: number) {
  for (const [cents, pan, lag, level, decay] of [[-6, -.26, 0, .80, .48], [8, .34, .008, .28, .32]]) {
    const source = ctx.createBufferSource(), gain = ctx.createGain(), position = ctx.createStereoPanner()
    const at = when + lag
    source.buffer = buffer
    source.detune.value = cents
    position.pan.value = pan
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(level, at + .002)
    gain.gain.setValueAtTime(level, at + .054)
    gain.gain.exponentialRampToValueAtTime(.0001, at + decay)
    source.connect(gain).connect(position).connect(bus)
    source.onended = () => { source.disconnect(); gain.disconnect(); position.disconnect() }
    source.start(at)
    source.stop(at + decay)
  }
}
function bladeAccent(ctx: BaseAudioContext, bus: AudioNode, noise: AudioBuffer, kind: 'execute' | 'break' | 'heavy') {
  const now = ctx.currentTime, execute = kind === 'execute', broken = kind === 'break'
  const intake = execute ? .048 : .030, strike = now + intake
  partial(ctx, bus, now, 48, .075, intake - .006, 81, intake * .48)
  partial(ctx, bus, strike, execute ? 128 : 107, execute ? .32 : .24, .19, 47, .003)
  grit(ctx, bus, noise, strike, broken ? 3400 : 1850, 560, .24, execute ? .15 : .095, .005, 1.35)
  partial(ctx, bus, strike + .004, broken ? 1790 : 1170, .095, execute ? .32 : .21)
  return strike
}
function footfall(ctx: BaseAudioContext, bus: AudioNode, noise: AudioBuffer, e: Effect) {
  const now = ctx.currentTime, stone = e.z <= bridgeSouth
  const weight = .6 + Math.min(.4, (e.force ?? .12) * 2.2)
  grit(ctx, bus, noise, now, stone ? 1150 : 1780, stone ? 460 : 840,
    weight * (stone ? .075 : .092), stone ? .041 : .079, .005, .85)
  if (stone) partial(ctx, bus, now, 196, weight * .043, .055, 111)
  else grit(ctx, bus, noise, now + .022, 2350, 1250, weight * .044, .056, .009, 1.15)
}
function lootChime(ctx: BaseAudioContext, bus: AudioNode, rare: boolean, pickup: boolean) {
  const now = ctx.currentTime, base = rare ? 932 : 659
  const decay = (rare ? 1.17 : .67) * (pickup ? .58 : 1)
  const strike = pickup ? now + .068 : now
  if (pickup) partial(ctx, bus, now, base * .84, .095, .19)
  const pitch = base * (pickup ? 1.26 : 1)
  partial(ctx, bus, strike, pitch, .13, decay)
  partial(ctx, bus, strike, pitch * 1.008, .032, decay * .89)
  partial(ctx, bus, strike, pitch * 2.61, .055, decay * .56)
  partial(ctx, bus, strike, pitch * 4.09, .022, decay * .30)
}
function judgmentSound(ctx: BaseAudioContext, bus: AudioNode, noise: AudioBuffer, age: number) {
  const now = ctx.currentTime
  const beat = (delay: number) => now + Math.max(0, delay - age / 60)
  partial(ctx, bus, now, 84, .16, .36, 61, .051)
  partial(ctx, bus, now, 129, .065, .29, 108, .035)
  for (let i = 0; i < 3; i++) {
    const at = beat(.14 + i * .058)
    const gust = ctx.createBufferSource(), band = ctx.createBiquadFilter(), gain = ctx.createGain()
    gust.buffer = noise
    band.type = 'bandpass'
    band.Q.value = .95
    band.frequency.setValueAtTime(870 + i * 170, at)
    band.frequency.exponentialRampToValueAtTime(2580 - i * 170, at + .061)
    band.frequency.exponentialRampToValueAtTime(440, at + .19)
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(.22 - i * .025, at + .055)
    gain.gain.exponentialRampToValueAtTime(.0001, at + .20)
    gust.connect(band).connect(gain).connect(bus)
    gust.onended = () => { gust.disconnect(); band.disconnect(); gain.disconnect() }
    gust.start(at, i * .013, .205)
  }
  const landing = beat(.38)
  partial(ctx, bus, landing, 103, .22, .57, 42)
  partial(ctx, bus, landing, 296, .12, .78, 247)
  partial(ctx, bus, landing + .009, 761, .065, .68)
  partial(ctx, bus, landing + .015, 1785, .033, .35)
}
const groups: Record<string, RegExp> = {
  swing: /swing|whoosh|slash|swish/,
  hit: /hit|impact|strike/,
  parry: /parry|clang|clash|block/,
  wind: /wind|snow|ambient|blizzard/,
  step: /step|foot/,
  magic: /magic|soul|burst|spell|thunder|slam/,
  drink: /drink|potion|gourd/
}
export class AudioDirector {
  private cinemaOn = false
  private introFinished = false
  private warned = new Set<string>()
  private covered = new Set<string>()
  private replacements: Presentation['audio'] = { voice: {}, music: {}, sfx: {} }
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private effects: GainNode | null = null
  private confirmation: GainNode | null = null
  private music: GainNode | null = null
  private voice: GainNode | null = null
  private samples = new Map<string, Promise<AudioBuffer>>()
  private thunder: AudioBuffer | null = null
  private swordWind: AudioBuffer | null = null
  private bank: Record<string, string[]> = {}
  private tracks: Record<string, string> = {}
  private loops = new Map<string, Loop>()
  private prev = new Map<string, string>()
  private lines = new Map<string, VoiceLine>()
  private voices: AssetMap = {}
  private inputReady = false
  private loadTask: Promise<void>
  private lastFx = -1
  private heard = { voice: new Set<string>(), music: new Set<string>(), sfx: new Set<string>() }
  evidence() {
    return { voice: [...this.heard.voice], music: [...this.heard.music], sfx: [...this.heard.sfx],
      mix: { music: this.music?.gain.value ?? musicGain, effects: effectsGain, speaking: !!this.speaking } }
  }
  private scene = ''
  private queueVersion = 0
  private speaking: AudioBufferSourceNode | null = null
  private musicMode = ''
  private subtitle = document.createElement('div')
  muted = false
  constructor() {
    try {
      this.muted = localStorage.getItem('zy-muted') === '1'
    } catch {}
    this.subtitle.className = 'voice-caption awakening-line'
    this.subtitle.hidden = true
    this.subtitle.setAttribute('aria-live', 'polite')
    document.querySelector('#interface')?.append(this.subtitle)
    this.loadTask = this.prepare()
  }
  private async prepare() {
    const [lib, pres] = await Promise.all([catalog, presentationReady])
    const a = {
      sfx: { ...lib.audio.sfx, ...pres.audio.sfx },
      music: { ...lib.audio.music, ...pres.audio.music }
    }
    for (const [id, text] of Object.entries(dialogue)) {
      this.voices[id] = '/assets/audio/voice/' + id + '.mp3'
      this.lines.set(id, { id, role: speaker(id), text })
    }
    if (a.music.bgm_brothers) this.tracks.brothers = a.music.bgm_brothers
    for (const [key, re] of Object.entries(groups))
      this.bank[key] = Object.entries(a.sfx)
        .filter(([id]) => re.test(id.toLowerCase()))
        .map(([, url]) => url)
    for (const [key, re] of Object.entries({
      explore: /explor|travel|trail|ambient|journey/,
      combat: /combat|battle|fight/,
      boss: /boss|master|duel/
    })) {
      const track = Object.entries(a.music).find(([id]) => re.test(id.toLowerCase()))
      if (track) this.tracks[key] = track[1]
    }
    this.overrides(pres)
    this.inputReady = true
  }
  overrides(cast: Presentation) {
    const replacement = cast.audio
    for (const [id, info] of Object.entries(cast.captions || {})) this.lines.set(id, { id, ...info })
    this.replacements = replacement
    Object.assign(this.voices, replacement.voice)
    for (const [id, url] of Object.entries(replacement.music)) {
      const key = id.replace(/^bgm_/, '')
      if (this.tracks[key] !== url) this.musicMode = ''
      this.tracks[key] = url
    }
    for (const [key, re] of Object.entries(groups))
      if (this.bank[key])
        for (const [id, url] of Object.entries(replacement.sfx)) {
          if (!re.test(id)) continue
          const index = this.bank[key].findIndex((x) => x.split('/').at(-1)?.split('.')[0] === id)
          if (index >= 0) this.bank[key][index] = url
          else this.bank[key].push(url)
        }
  }
  coveredScene(phase: string) {
    this.covered.add(phase)
  }
  skipIntro() {
    this.introFinished = true
  }
  cinema(on: boolean) {
    this.cinemaOn = on
    if (on) {
      this.stopVoice()
      // Keep the combat score at its entry cue while the film plays its own soundtrack.
      for (const [id, loop] of this.loops) {
        if (id === 'wind') continue
        clearTimeout(loop.pauseTimer)
        loop.pauseTimer = undefined
        loop.element.pause()
      }
      this.musicMode = ''
    }
    if (this.master && this.ctx)
      this.master.gain.setTargetAtTime(on || this.muted ? 0 : 0.83, this.ctx.currentTime, 0.018)
  }
  unlock() {
    if (!this.ctx) {
      this.ctx = new AudioContext()
      this.master = this.ctx.createGain()
      this.effects = this.ctx.createGain()
      this.confirmation = this.ctx.createGain()
      this.music = this.ctx.createGain()
      this.voice = this.ctx.createGain()
      const limiter = this.ctx.createDynamicsCompressor()
      limiter.threshold.value = -7
      limiter.ratio.value = 6
      this.master.connect(limiter).connect(this.ctx.destination)
      this.effects.connect(this.master)
      this.confirmation.connect(this.effects)
      this.music.connect(this.master)
      this.voice.connect(this.master)
      this.master.gain.value = this.muted || this.cinemaOn ? 0 : 0.83
      this.effects.gain.value = effectsGain
      this.confirmation.gain.value = confirmationGain
      this.music.gain.value = musicGain
      this.voice.gain.value = 1
      this.thunder = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * .94), this.ctx.sampleRate)
      this.swordWind = this.ctx.createBuffer(1, Math.ceil(this.ctx.sampleRate * .25), this.ctx.sampleRate)
      const wind = this.swordWind.getChannelData(0)
      const noise = this.thunder.getChannelData(0)
      let low = 0
      for (let i = 0; i < noise.length; i++) {
        const t = i / this.ctx.sampleRate
        const white = Math.random() * 2 - 1
        if (i < wind.length) wind[i] = white
        low += (white - low) * .027
        const roll = Math.exp(-t * 5.9) + .38 * Math.exp(-Math.abs(t - .23) * 14)
        noise[i] = roll * (low * 2.3 + .21 * Math.sin(t * 297 - t * t * 81)) * Math.min(1, t * 100)
      }
      void this.loadTask.then(() => {
        for (const url of new Set(
          Object.entries(this.bank)
            .filter(([k]) => k !== 'wind')
            .flatMap(([, v]) => v)
        ))
          void this.buffer(url).catch(() => {})
        const wind = this.bank.wind?.[0]
        if (wind) this.loop('wind', wind, this.effects!, .13)
      })
    }
    if (this.loops.get(this.musicMode)?.element.paused) this.musicMode = ''
    if (this.ctx.state === 'suspended') void this.ctx.resume().then(() => {
      if (this.loops.get(this.musicMode)?.element.paused) this.musicMode = ''
    })
  }
  reset() {
    this.stopVoice()
    this.introFinished = false
    this.warned.clear()
    this.covered.clear()
    this.scene = ''
    this.lastFx = -1
  }
  pause(value: boolean) {
    if (!this.ctx) return
    if (value && this.ctx.state === 'running') void this.ctx.suspend()
    else if (!value && this.ctx.state === 'suspended') void this.ctx.resume()
  }
  toggle() {
    this.unlock()
    this.muted = !this.muted
    this.master!.gain.setTargetAtTime(this.muted || this.cinemaOn ? 0 : 0.83, this.ctx!.currentTime, 0.022)
    try {
      localStorage.setItem('zy-muted', this.muted ? '1' : '0')
    } catch {}
  }
  private buffer(url: string) {
    let value = this.samples.get(url)
    if (!value) {
      value = fetch(url)
        .then((r) => {
          if (!r.ok) throw Error('音频加载失败 ' + url)
          return r.arrayBuffer()
        })
        .then((bytes) => this.ctx!.decodeAudioData(bytes))
      this.samples.set(url, value)
    }
    return value
  }
  private loop(id: string, url: string, out: GainNode, volume: number) {
    let l = this.loops.get(id)
    if (!l) {
      const element = new Audio(url)
      element.loop = true
      element.preload = 'auto'
      const gain = this.ctx!.createGain()
      gain.gain.value = 0
      this.ctx!.createMediaElementSource(element).connect(gain).connect(out)
      l = { element, gain }
      this.loops.set(id, l)
    }
    window.clearTimeout(l.pauseTimer)
    l.pauseTimer = undefined
    if (l.element.getAttribute('src') !== url) l.element.src = url
    if (l.element.paused)
      void l.element
        .play()
        .then(() => {
          if (id !== 'wind') this.heard.music.add(id)
        })
        .catch(() => {})
    const now = this.ctx!.currentTime
    l.gain.gain.cancelAndHoldAtTime(now)
    l.gain.gain.linearRampToValueAtTime(volume, now + 0.75)
    return l
  }
  private async pickSample(id: string) {
    const direct = this.replacements.sfx[id === 'peril' ? 'parry_clang_heavy' : id]
    const options = direct ? [direct] : this.bank[id] || []
    if (!options.length) return
    const variants = options.length > 1 ? options.filter((x) => x !== this.prev.get(id)) : options
    const url = variants[Math.floor(Math.random() * variants.length)]
    this.prev.set(id, url)
    const b = await this.buffer(url).catch(() => null)
    if (!b || this.cinemaOn) return
    this.heard.sfx.add(id)
    return b
  }
  private async sample(id: string, volume: number, when = 0) {
    const ctx = this.ctx!, b = await this.pickSample(id)
    if (!b) return
    const at = Math.max(ctx.currentTime, when)
    const source = ctx.createBufferSource(), g = ctx.createGain()
    source.buffer = b
    source.playbackRate.value = 0.94 + Math.random() * 0.12
    g.gain.value = volume
    source.connect(g).connect(this.effects!)
    if (id === 'peril') {
      source.playbackRate.value = 1.62
      g.gain.setValueAtTime(volume, ctx.currentTime)
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.23)
      source.start(at, 0.035, 0.36)
    } else source.start(at)
    source.onended = () => {
      source.disconnect()
      g.disconnect()
    }
  }
  private event(e: Effect) {
    if ((e.type === 'lootLanded' || e.type === 'pickup') && this.ctx && this.effects) {
      lootChime(this.ctx, this.effects, e.hue === 43, e.type === 'pickup')
      this.heard.sfx.add(e.type)
      return
    }
    if (e.type === 'sword_judgment' && this.ctx && this.effects && this.swordWind) {
      judgmentSound(this.ctx, this.effects, this.swordWind, e.age)
      this.heard.sfx.add('sword_judgment')
      return
    }
    if (e.type === 'earthStrike' && e.source === 'sword_judgment') return
    if (e.type === 'parry' && this.ctx && this.confirmation && this.swordWind) {
      const ctx = this.ctx, bus = this.confirmation, strike = ctx.currentTime + .006
      parryRing(ctx, bus, this.swordWind, strike)
      const key = this.replacements.sfx.parry_clang_heavy ? 'parry_clang_heavy' : 'parry'
      void this.pickSample(key).then(buffer => {
        if (buffer) clangPair(ctx, bus, buffer, Math.max(ctx.currentTime, strike))
      })
      this.heard.sfx.add('parryBell')
      return
    }
    // The execution draw has its own accent. Its later contact keeps the armor sample.
    const accent = e.type === 'bladeImpact' && e.emphasis !== 'execute' ? e.emphasis : e.type
    if ((accent === 'break' || accent === 'heavy' || accent === 'execute') && this.ctx && this.effects && this.swordWind) {
      const strike = bladeAccent(this.ctx, this.effects, this.swordWind, accent)
      const key = accent === 'execute' ? 'heavy_slash_whoosh' : 'hit_flesh_armor'
      const fallback = accent === 'execute' ? 'swing' : 'hit'
      void this.sample(this.replacements.sfx[key] ? key : fallback, impactLevel, strike)
      return
    }
    if (e.type === 'footprint' && this.ctx && this.effects && this.swordWind) {
      footfall(this.ctx, this.effects, this.swordWind, e)
      if (this.bank.step?.length) void this.sample('step', .07)
      this.heard.sfx.add('footprint')
      return
    }
    if (e.type === 'ignition' && this.ctx && this.thunder && this.effects) {
      const rumble = this.ctx.createBufferSource()
      rumble.buffer = this.thunder
      rumble.connect(this.effects)
      rumble.onended = () => rumble.disconnect()
      rumble.start()
      this.heard.sfx.add('awakeningThunder')
    }
    if (e.type === 'perfectDodge' && this.ctx && this.effects) {
      const ctx = this.ctx, oscillator = ctx.createOscillator(), gain = ctx.createGain()
      oscillator.type = 'sine'
      oscillator.frequency.setValueAtTime(1380, ctx.currentTime)
      oscillator.frequency.exponentialRampToValueAtTime(590, ctx.currentTime + 0.20)
      gain.gain.setValueAtTime(0.001, ctx.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.105, ctx.currentTime + 0.025)
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.24)
      oscillator.connect(gain).connect(this.effects)
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect() }
      oscillator.start()
      oscillator.stop(ctx.currentTime + 0.25)
      this.heard.sfx.add('perfectDodge')
      return
    }
    const call = brotherCalls[e.type]
    if (call) {
      void this.say([call])
      return
    }
    const direct = (
      {
        heavySlash: 'heavy_slash_whoosh',
        bladeImpact: 'hit_flesh_armor',
        abyssGateOpen: 'abyss_gate_open'
      } as Record<string, string>
    )[e.type]
    if (direct && this.replacements.sfx[direct]) {
      void this.sample(direct, e.type === 'abyssGateOpen' ? 1.14 : impactLevel)
      return
    }
    const group =
      (
        {
          slash: 'swing',
          heavySlash: 'swing',
          enemySlash: 'swing',
          hit: 'hit',
          bladeImpact: 'hit',
          shield: 'parry',
          clash: 'parry',
          drink: 'drink',
          ignition: 'magic',
          earthStrike: 'magic',
          thrust: 'swing',
          wound: 'hit'
        } as Record<string, string>
      )[e.type] || (/nova|cleave|triple|chain|vortex|phantom/.test(e.type) ? 'magic' : '')
    if (group) void this.sample(group, group === 'swing' ? .53 : group === 'hit' ? impactLevel : .73)
  }
  private duckMusic(speaking: boolean) {
    if (!this.music || !this.ctx) return
    const gain = this.music.gain, now = this.ctx.currentTime
    gain.cancelAndHoldAtTime(now)
    gain.linearRampToValueAtTime(musicGain * (speaking ? dialogueMix.gain : 1), now + (speaking ? dialogueMix.attack : dialogueMix.release))
  }
  private stopVoice() {
    this.queueVersion++
    if (this.speaking) {
      this.speaking.stop()
      this.speaking = null
      this.duckMusic(false)
    }
    this.subtitle.replaceChildren()
    this.subtitle.hidden = true
    this.subtitle.classList.remove('on')
  }
  private async say(ids: string[]) {
    this.stopVoice()
    const version = this.queueVersion,
      ctx = this.ctx!
    for (const id of ids) {
      const url = this.voices[id],
        line = this.lines.get(id)
      if (!line && !url) continue
      const b = url ? await this.buffer(url).catch(() => null) : null
      if (version !== this.queueVersion) return
      this.subtitle.hidden = !line
      this.subtitle.classList.toggle('on', !!line)
      if (line) {
        const role = document.createElement('small')
        role.textContent = line.role
        this.subtitle.dataset.line = id
        this.subtitle.dataset.brother = String(/^b[12]_/.test(id))
        this.subtitle.replaceChildren(role, document.createTextNode(line.text))
      }
      if (!b) {
        if (!line) continue
        await new Promise<void>((r) =>
          window.setTimeout(r, Math.max(1500, Math.min(3800, line.text.length * 110)))
        )
        if (version !== this.queueVersion) return
        continue
      }
      if (version !== this.queueVersion) return
      const source = ctx.createBufferSource()
      this.heard.voice.add(id)
      source.buffer = b
      source.connect(this.voice!)
      this.speaking = source
      await new Promise<void>((resolve) => {
        source.onended = () => {
          source.disconnect()
          if (this.speaking === source) {
            this.speaking = null
            this.subtitle.hidden = true
            this.duckMusic(false)
          }
          resolve()
        }
        this.duckMusic(true)
        source.start()
      })
      if (version !== this.queueVersion) return
    }
    if (version === this.queueVersion) {
      this.subtitle.hidden = true
      this.subtitle.classList.remove('on')
    }
  }
  update(s: World, playEffects = true, sceneWillNarrate = false) {
    if (!this.ctx || !this.inputReady || this.cinemaOn) return
    if (s.serial < this.lastFx) this.lastFx = -1
    // One display frame can span six simulation ticks on a busy GPU.
    if (playEffects) for (const e of s.effects) if (e.id > this.lastFx && e.age <= 6) this.event(e)
    this.lastFx = s.serial
    const tells = s.enemies.filter((a) => perilous(a) && a.age >= a.duration * 0.37)
    for (const a of tells) if (!this.warned.has(a.id) && playEffects) void this.sample('peril', 0.55)
    this.warned = new Set(tells.map((a) => a.id))
    const near = s.enemies.some((e) => e.hp > 0 && Math.hypot(e.x - s.player.x, e.z - s.player.z) < 10)
    const musicMode =
      s.bossEntered && s.stage === 3 && ['draw', 'battle'].includes(s.phase)
        ? 'boss'
        : s.brothers && this.tracks.brothers && ['battle', 'bridgeIntro', 'bridgeYield'].includes(s.phase)
          ? 'brothers'
          : s.phase === 'battle' && near
            ? 'combat'
            : 'explore'
    if (musicMode !== this.musicMode) {
      this.musicMode = musicMode
      for (const [id, l] of this.loops)
        if (id !== 'wind' && id !== musicMode && !l.element.paused && l.pauseTimer === undefined) {
          const now = this.ctx.currentTime
          l.gain.gain.cancelAndHoldAtTime(now)
          l.gain.gain.linearRampToValueAtTime(0, now + 0.75)
          l.pauseTimer = window.setTimeout(() => {
            l.pauseTimer = undefined
            if (this.musicMode !== id) {
              // A suspended context may have stopped its audio clock before the timeout.
              const end = this.ctx!.currentTime
              l.gain.gain.cancelScheduledValues(end)
              l.gain.gain.setValueAtTime(0, end)
              l.element.pause()
            }
          }, 780)
        }
      if (this.tracks[musicMode]) this.loop(musicMode, this.tracks[musicMode], this.music!, scoreLevel)
    }
    // A simulation step can enter a movie one frame before its player opens.
    if (sceneWillNarrate) return
    const key = [s.stage, s.phase, s.phase === 'interlude' ? s.lastVerdict?.mind.flaw : '', s.bossPhase].join(
      '/'
    )
    if (key !== this.scene) {
      const prev = this.scene
      this.scene = key
      let ids: string[] = []
      if (s.stage === 1 && s.phase === 'battle' && !prev.startsWith('1/battle/'))
        ids = this.introFinished
          ? ['h_determination']
          : ['m_intro_1', 'm_intro_2', 'h_determination']
      if (s.phase === 'bridgeIntro' && !this.covered.has('bridgeIntro')) ids = ['b1_intro', 'b2_intro']
      if (s.phase === 'bridgeYield') {
        ids = ['b1_yield', 'b2_yield']
        for (const id of ids) if (this.voices[id]) void this.buffer(this.voices[id]).catch(() => {})
      }
      if (s.phase === 'interlude' && s.lastVerdict && !s.brothers) {
        const f = s.lastVerdict.mind.flaw
        ids = [f === 'greed' ? 'm_taunt_1' : f === 'roll' ? 'm_taunt_2' : 'm_act1_clear']
      }
      if (s.phase === 'draw' && !this.covered.has('draw')) ids = ['m_phase1_start']
      if (s.phase === 'battle' && s.bossPhase === 2) ids = ['m_phase2_roar']
      if (s.phase === 'ending' && !this.covered.has('ending')) ids = ['m_defeat_1', 'm_defeat_2']
      if (ids.length) void this.say(ids)
      else if (
        s.phase === 'title' ||
        s.phase === 'defeat' ||
        (prev && prev.split('/')[0] !== String(s.stage) && !prev.startsWith('2/interlude/'))
      )
        this.stopVoice()
    }
  }
}
