import { presentationReady, type Presentation } from './cutscenes'
import { dialogue, dialogueMix, perilous, speaker } from './beats'
import { brotherCalls } from './brothers'
import { catalog, type AssetMap } from './library'
import { bridgeSouth } from './route'
import type { Effect, Kind, World } from './types'
type VoiceLine = { id: string; text: string; role: string }
type Loop = { element: HTMLAudioElement; gain: GainNode; pauseTimer?: number; targetUrl?: string; currentHref?: string }
const nativeCurrentSrc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentSrc')?.get
type Weather = 'pines' | 'bridge' | 'storm' | 'dawn'
const effectsGain = 0.86
const musicGain = effectsGain / 3
const confirmationGain = .62
// The score's fader, through the music bus, sits at 35% of a full confirmation.
const scoreLevel = confirmationGain * 1.05
const impactLevel = .56
// The first fight's theme opens more quietly than the bridge and master cues.
const weatherLevel = (musicMode: string) => musicMode === 'combat' ? .40 : .90
function entryTime(id: string, duration: number) {
  if (!Number.isFinite(duration) || duration <= 32) return 0
  if (id === 'brothers') return Math.min(18, duration - 1)
  if (id === 'explore') return duration * .28
  return 0
}
function weatherOf(s: World): Weather {
  if (s.phase === 'ending' || s.phase === 'victory') return 'dawn'
  return s.stage === 1 ? 'pines' : s.stage === 2 ? 'bridge' : 'storm'
}
function place(ctx: BaseAudioContext, gain: GainNode, out: AudioNode, pan: number) {
  if (!pan) {
    gain.connect(out)
    return
  }
  const position = ctx.createStereoPanner()
  position.pan.value = pan
  gain.connect(position).connect(out)
  return position
}
// Each partial has its own decay so the struck metal loses its bright edge before the body stops ringing.
function partial(ctx: BaseAudioContext, out: AudioNode, when: number, hz: number, level: number,
  duration: number, endHz = hz, attack = .005, pan = 0) {
  const tone = ctx.createOscillator(), gain = ctx.createGain()
  tone.frequency.setValueAtTime(hz, when)
  if (hz !== endHz) tone.frequency.exponentialRampToValueAtTime(endHz, when + duration * .82)
  gain.gain.setValueAtTime(0, when)
  gain.gain.linearRampToValueAtTime(level, when + attack)
  gain.gain.exponentialRampToValueAtTime(.0001, when + duration)
  tone.connect(gain)
  const position = place(ctx, gain, out, pan)
  tone.onended = () => { tone.disconnect(); gain.disconnect(); position?.disconnect() }
  tone.start(when)
  tone.stop(when + duration)
}
function grit(ctx: BaseAudioContext, out: AudioNode, noise: AudioBuffer, when: number, hz: number,
  endHz: number, level: number, duration: number, attack: number, q: number, pan = 0, attackHz = hz) {
  const source = ctx.createBufferSource(), band = ctx.createBiquadFilter(), gain = ctx.createGain()
  source.buffer = noise
  source.loop = duration > noise.duration
  band.type = 'bandpass'
  band.Q.value = q
  band.frequency.setValueAtTime(hz, when)
  if (attackHz !== hz) band.frequency.exponentialRampToValueAtTime(attackHz, when + attack)
  if (endHz !== attackHz) band.frequency.exponentialRampToValueAtTime(endHz, when + duration)
  gain.gain.setValueAtTime(0, when)
  gain.gain.linearRampToValueAtTime(level, when + attack)
  gain.gain.exponentialRampToValueAtTime(.0001, when + duration)
  source.connect(band).connect(gain)
  const position = place(ctx, gain, out, pan)
  source.onended = () => { source.disconnect(); band.disconnect(); gain.disconnect(); position?.disconnect() }
  source.start(when, Math.random() * Math.max(0, noise.duration - duration), duration)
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
function footfall(ctx: BaseAudioContext, bus: AudioNode, noise: AudioBuffer, e: Effect, weather: Weather) {
  const now = ctx.currentTime
  const weight = .6 + Math.min(.4, (e.force ?? .12) * 2.2)
  if (weather === 'pines' && e.z > bridgeSouth) {
    grit(ctx, bus, noise, now, 1780, 840, weight * .17, .093, .008, 1.2, 0, 1850)
    grit(ctx, bus, noise, now + .026, 2350, 1250, weight * .105, .069, .007, 1.5, 0, 2600)
  } else if (weather === 'bridge' || weather === 'pines') {
    // The northern end of the first trail already meets bare bridge stone.
    grit(ctx, bus, noise, now, weather === 'pines' ? 1150 : 1280, 670, weight * .14, .037, .003, 1.3, 0, 1280)
    partial(ctx, bus, now, 210, weight * .105, .095, 174, .003)
  } else if (weather === 'storm') {
    partial(ctx, bus, now, 175, weight * .095, .10, 128, .003)
    grit(ctx, bus, noise, now, 3200, 1960, weight * .23, .087, .006, 1.3)
    grit(ctx, bus, noise, now + .029, 4800, 3380, weight * .14, .070, .004, 2.1, .25)
  } else {
    partial(ctx, bus, now, 308, weight * .08, .10, 242, .004)
    grit(ctx, bus, noise, now + .012, 910, 620, weight * .08, .05, .006, 1.1)
  }
}
// Render the weather once per location. The live mixer only needs a stereo loop and a crossfade.
async function renderWeather(weather: Weather, wind?: AudioBuffer) {
  const seconds = { pines: 22, bridge: 16, storm: 18, dawn: 23 }[weather]
  const rate = 24000, ctx = new OfflineAudioContext(2, seconds * rate, rate)
  const mix = ctx.createGain(), noise = ctx.createBuffer(2, 2 * rate, rate)
  for (let channel = 0; channel < 2; channel++) {
    const pcm = noise.getChannelData(channel)
    for (let i = 0; i < pcm.length; i++) pcm[i] = Math.random() * 2 - 1
  }
  mix.gain.setValueAtTime(0, 0)
  mix.gain.linearRampToValueAtTime(1, .008)
  mix.gain.setValueAtTime(1, seconds - .008)
  mix.gain.linearRampToValueAtTime(0, seconds)
  mix.connect(ctx.destination)
  const air = (low: number, high: number, level: number, cycles: number, q = .82) => {
    const source = ctx.createBufferSource(), band = ctx.createBiquadFilter(), gain = ctx.createGain()
    source.buffer = noise
    source.loop = true
    band.type = 'bandpass'
    band.Q.value = q
    for (let i = 0; i <= 64; i++) {
      const phase = Math.PI * 2 * i / 64, at = seconds * i / 64
      const gust = .5 - .32 * Math.cos(cycles * phase) - .18 * Math.cos((cycles + 2) * phase)
      band.frequency.linearRampToValueAtTime(low + (high - low) * gust, at)
      gain.gain.linearRampToValueAtTime(level * (.48 + .52 * gust), at)
    }
    source.connect(band).connect(gain).connect(mix)
    source.onended = () => { source.disconnect(); band.disconnect(); gain.disconnect() }
    source.start()
    source.stop(seconds)
  }
  if (weather === 'pines') {
    air(770, 1910, .080, 4)
    if (wind) {
      const sample = ctx.createBufferSource(), gain = ctx.createGain()
      sample.buffer = wind
      sample.loop = true
      gain.gain.value = .05
      sample.connect(gain).connect(mix)
      sample.onended = () => { sample.disconnect(); gain.disconnect() }
      sample.start()
      sample.stop(seconds)
    }
    for (const at of [2.8, 16.1]) {
      partial(ctx, mix, at, 294, .028, 2.9, 294, .085, -.40)
      partial(ctx, mix, at + .019, 771, .011, 1.8, 771, .09, -.34)
    }
  } else if (weather === 'bridge') {
    air(155, 820, .16, 3)
    air(740, 1490, .064, 4, 3.6)
    for (const [at, side] of [[.65, -.55], [5.8, .42], [11.4, -.35]]) {
      grit(ctx, mix, noise, at, 220, 470, .19, .56, .26, 2.7, side)
      partial(ctx, mix, at, 118, .088, .57, 164, .24, side)
      for (const lag of [.38, .49]) {
        partial(ctx, mix, at + lag, 1470, .082, .26, 1470, .002, side)
        partial(ctx, mix, at + lag, 2335, .042, .18, 2335, .002, side)
      }
    }
  } else if (weather === 'storm') {
    air(2600, 4450, .12, 2) // Rain curtain beyond the eaves.
    air(145, 370, .19, 9)  // Low, fluttering brazier flame.
    for (let at = .04; at < seconds - .2; at += .065 + Math.random() * .14) {
      grit(ctx, mix, noise, at, 3100 + Math.random() * 2400, 2100, .16, .039, .002, 2.3, Math.random() * 1.6 - .8)
    }
    for (const at of [.9, 10.6]) {
      grit(ctx, mix, noise, at, 170, 58, .27, 1.7, .42, .75)
      partial(ctx, mix, at + .14, 71, .08, 1.6, 39, .28, -.23)
      partial(ctx, mix, at + .69, 58, .046, 1.3, 36, .22, .39)
    }
  } else {
    air(360, 740, .052, 2)
    for (const at of [.24, 9.2, 16.8]) {
      for (const [hz, level, decay, pan] of [[392, .092, 4.7, -.12], [588, .041, 3.8, .23],
        [784, .032, 3.1, -.26], [1181, .017, 2.1, .34]]) {
        partial(ctx, mix, at, hz, level, decay, hz, .042, pan)
      }
    }
  }
  const buffer = await ctx.startRendering()
  mix.disconnect()
  return buffer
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
const guardians = new Set<Kind>(['sentinel', 'elder', 'swift', 'master'])
function weaponSound(ctx: BaseAudioContext, bus: AudioNode, noise: AudioBuffer, at: number,
  kind: Kind, contact: boolean, awakened: boolean, pan: number) {
  if (kind === 'sentinel') {
    if (contact) {
      grit(ctx, bus, noise, at, 2860, 1060, .27, .049, .002, 1.5, pan)
      for (const [hz, level, decay] of [[330, .25, .52], [545, .15, .37], [890, .105, .26]])
        partial(ctx, bus, at, hz, level, decay, hz, .003, pan)
    } else {
      grit(ctx, bus, noise, at, 310, 690, .29, .135, .028, 2.8, pan)
      partial(ctx, bus, at, 185, .085, .15, 132, .018, pan)
      grit(ctx, bus, noise, at + .064, 910, 265, .34, .23, .047, .8, pan)
    }
  } else if (kind === 'elder') {
    if (contact) {
      partial(ctx, bus, at, 172, .23, .17, 154, .003, pan)
      partial(ctx, bus, at + .014, 381, .09, .11, 358, .002, pan)
      grit(ctx, bus, noise, at, 1050, 360, .25, .071, .003, 1.2, pan)
    } else {
      partial(ctx, bus, at, 72, .34, .36, 38, .039, pan)
      grit(ctx, bus, noise, at, 510, 130, .45, .29, .064, .67, pan)
    }
  } else if (kind === 'swift') {
    if (contact) {
      grit(ctx, bus, noise, at, 2250, 1150, .18, .052, .002, 1.4, pan)
      partial(ctx, bus, at, 1660, .105, .12, 1580, .002, pan)
    } else {
      partial(ctx, bus, at, 2450, .17, .105, 920, .004, pan)
      grit(ctx, bus, noise, at + .008, 4370, 1720, .27, .087, .006, 1.65, pan)
    }
  } else {
    if (contact) {
      partial(ctx, bus, at, 468, .15, .26, 449, .003, pan)
      partial(ctx, bus, at, 1277, .084, .19, 1277, .002, pan)
      grit(ctx, bus, noise, at + .011, 2510, 760, .19, .13, .007, 1.5, pan)
    } else {
      partial(ctx, bus, at, awakened ? 85 : 96, awakened ? .34 : .25, awakened ? .48 : .28, 41, .018, pan)
      grit(ctx, bus, noise, at, 330, 107, .32, .24, .035, .8, pan)
      grit(ctx, bus, noise, at + .031, awakened ? 5220 : 3470, 1490, awakened ? .40 : .26, .21, .016, 1.5, pan)
      if (awakened) partial(ctx, bus, at + .12, 126, .14, .34, 47, .022, pan)
    }
  }
}
function soulSound(ctx: BaseAudioContext, bus: AudioNode, noise: AudioBuffer, e: Effect) {
  const now = ctx.currentTime
  switch (e.type) {
    case 'wave_triple':
      for (let i = 0; i < 3; i++) {
        const at = now + i * .062, side = (i - 1) * .48
        partial(ctx, bus, at, 880 + i * 360, .15, .102, 620 + i * 260, .005, side)
        grit(ctx, bus, noise, at, 2020 + i * 420, 640, .26, .15, .016, 1.2, side)
      }
      break
    case 'frost_nova':
      partial(ctx, bus, now, 670, .15, .18, 145, .048)
      grit(ctx, bus, noise, now, 1740, 560, .24, .16, .058, 1.7)
      for (const [i, [hz, side]] of [[2900, .48], [3570, -.36], [4390, -.58], [5200, .28]].entries()) {
        const at = now + .105 + i * .026
        partial(ctx, bus, at, hz, .11 - i * .012, .33 - i * .039, hz, .002, side)
        grit(ctx, bus, noise, at, hz, hz * .85, .18, .032, .002, 3.2, side)
      }
      break
    case 'thunder_chain':
      for (const [i, lag] of [0, .026, .083, .129, .185].entries()) {
        grit(ctx, bus, noise, now + lag, 5100 + i * 490, 3400, .52, .027, .0015, 4.8, i % 2 ? .52 : -.5)
      }
      partial(ctx, bus, now + .09, 108, .33, .56, 39, .008)
      grit(ctx, bus, noise, now + .14, 270, 58, .41, .64, .075, .76, .16)
      break
    case 'vortex_pull': {
      const pull = (30 - e.age) / 60
      partial(ctx, bus, now, 155, .22, pull, 44, pull * .78, -.19)
      partial(ctx, bus, now, 159, .19, pull, 45, pull * .78, .19)
      grit(ctx, bus, noise, now, 370, 1360, .28, pull, pull * .82, 2.1)
      partial(ctx, bus, now + pull, 74, .32, .27, 29, .003)
      break
    }
    case 'meteor_cleave': {
      const fall = (18 - e.age) / 60, impact = now + fall
      partial(ctx, bus, now, 980, .18, fall, 140, .035, -.31)
      grit(ctx, bus, noise, now, 2850, 230, .32, fall, fall * .56, 1.1, .26)
      partial(ctx, bus, impact, 118, .36, .51, 34, .003)
      grit(ctx, bus, noise, impact, 1180, 92, .52, .37, .006, .74)
      grit(ctx, bus, noise, impact + .06, 1740, 410, .24, .21, .011, 1.4, .48)
      break
    }
    case 'phantom_clone': {
      const strike = now + (28 - e.age) / 60
      grit(ctx, bus, noise, now, 410, 3800, .37, .13, .10, 1.3, -.62)
      partial(ctx, bus, now + .10, 425, .16, .33, 457, .021, .48)
      partial(ctx, bus, now + .11, 437, .13, .32, 468, .025, .29)
      grit(ctx, bus, noise, strike, 6100, 1650, .46, .082, .002, 2.4, .59)
      partial(ctx, bus, strike, 178, .20, .16, 82, .003, .40)
      break
    }
    default: return false
  }
  return true
}
const groups: Record<string, RegExp> = {
  swing: /swing|whoosh|slash|swish/,
  hit: /hit|impact|strike/,
  parry: /parry|clang|clash|block/,
  wind: /wind|snow|ambient|blizzard/,
  step: /step|foot/,
  loot_chime: /^loot_chime$/,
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
  private musicBlobs = new Map<string, Promise<string>>()
  private weather?: Weather
  private weatherBuffers = new Map<Weather, Promise<AudioBuffer>>()
  private ambience?: { weather: Weather; source: AudioBufferSourceNode; gain: GainNode }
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
      void this.setWeather()
      // Keep the combat score at its entry cue while the film plays its own soundtrack.
      for (const loop of this.loops.values()) {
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
      })
    }
    if (this.loops.get(this.musicMode)?.element.paused) this.musicMode = ''
    if (this.ctx.state === 'suspended') void this.ctx.resume().then(() => {
      if (this.loops.get(this.musicMode)?.element.paused) this.musicMode = ''
    })
  }
  reset() {
    this.stopVoice()
    void this.setWeather()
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
  private async setWeather(weather?: Weather) {
    if (this.weather === weather) return
    this.weather = weather
    if (this.ambience?.weather === weather) return
    const ctx = this.ctx!
    let buffer: AudioBuffer | undefined
    if (weather) {
      let rendering = this.weatherBuffers.get(weather)
      if (!rendering) {
        const wind = weather === 'pines' && this.bank.wind?.[0]
        rendering = wind
          ? this.buffer(wind).catch(() => undefined).then(sample => renderWeather(weather, sample))
          : renderWeather(weather)
        this.weatherBuffers.set(weather, rendering)
      }
      try { buffer = await rendering } catch { this.weatherBuffers.delete(weather) }
      // A cutscene, retry or another stage may have taken the mixer while the bed was rendering.
      if (this.weather !== weather || this.ambience?.weather === weather || ctx.state === 'closed') return
    }
    const now = ctx.currentTime, fade = weather ? .95 : .035
    if (this.ambience) {
      const { gain, source } = this.ambience
      if (ctx.state === 'running') {
        gain.gain.cancelAndHoldAtTime(now)
        gain.gain.linearRampToValueAtTime(0, now + fade)
        source.stop(now + fade)
      } else {
        // A paused audio clock cannot finish a release envelope.
        source.onended = null
        source.stop()
        source.disconnect()
        gain.disconnect()
      }
      this.ambience = undefined
    }
    if (!buffer || !weather) return
    const source = ctx.createBufferSource(), gain = ctx.createGain()
    source.buffer = buffer
    source.loop = true
    gain.gain.setValueAtTime(0, now)
    gain.gain.linearRampToValueAtTime(weatherLevel(this.musicMode), now + fade)
    source.connect(gain).connect(this.effects!)
    source.onended = () => { source.disconnect(); gain.disconnect() }
    this.ambience = { weather, source, gain }
    source.start(now)
  }
  private musicBlobUrl(url: string) {
    const href = new URL(url, location.href).href
    let task = this.musicBlobs.get(href)
    if (!task) {
      task = fetch(href)
        .then(r => {
          if (!r.ok) throw Error('配乐加载失败 ' + href)
          return r.blob()
        })
        .then(blob => URL.createObjectURL(blob) + '#' + href)
      this.musicBlobs.set(href, task)
    }
    return { href, task }
  }
  private ensureLoop(id: string) {
    let l = this.loops.get(id)
    if (!l) {
      const element = new Audio()
      element.loop = true
      element.preload = 'auto'
      if (id === 'brothers') {
        element.addEventListener('timeupdate', () => {
          if (!element.paused && Number.isFinite(element.duration) && element.duration > 32 && element.currentTime < 17.5)
            element.currentTime = 18
        })
      }
      const gain = this.ctx!.createGain()
      gain.gain.value = 0
      this.ctx!.createMediaElementSource(element).connect(gain).connect(this.music!)
      const loop: Loop = { element, gain, targetUrl: '', currentHref: '' }
      Object.defineProperty(element, 'currentSrc', {
        configurable: true,
        get: () => loop.currentHref || (nativeCurrentSrc ? nativeCurrentSrc.call(element) : element.src)
      })
      l = loop
      this.loops.set(id, l)
    }
    return l
  }
  private loop(id: string, url: string, _out: GainNode, volume: number) {
    const l = this.ensureLoop(id)
    window.clearTimeout(l.pauseTimer)
    l.pauseTimer = undefined
    const { element, gain } = l
    const fadeIn = () => {
      const now = this.ctx!.currentTime
      gain.gain.cancelAndHoldAtTime(now)
      gain.gain.linearRampToValueAtTime(volume, now + .75)
    }
    const { href, task } = this.musicBlobUrl(url)
    const srcChanged = l.targetUrl !== href
    l.targetUrl = href
    const startPlayback = () => {
      if (this.cinemaOn || this.musicMode !== id || l.targetUrl !== href) return
      const entry = entryTime(id, element.duration)
      if (entry > 0 && element.currentTime < .05) element.currentTime = entry
      if (element.paused) {
        const now = this.ctx!.currentTime
        gain.gain.cancelScheduledValues(now)
        gain.gain.setValueAtTime(0, now)
        void element.play().then(() => {
          if (!this.cinemaOn && this.musicMode === id && l.targetUrl === href) {
            fadeIn()
            this.heard.music.add(id)
          }
        }).catch(() => {})
      } else fadeIn()
    }
    if (srcChanged || l.currentHref !== href) {
      void task.then(blobUrl => {
        if (l.targetUrl !== href) return
        let started = false
        const ready = () => {
          if (started || !Number.isFinite(element.duration) || !element.duration) return
          started = true
          element.onloadedmetadata = element.ondurationchange = null
          l.currentHref = href
          startPlayback()
        }
        element.onloadedmetadata = element.ondurationchange = ready
        element.src = blobUrl
        if (element.readyState >= 1 && Number.isFinite(element.duration) && element.duration > 0) ready()
      }).catch(() => this.musicBlobs.delete(href))
      return
    }
    startPlayback()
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
  private event(e: Effect, s: World) {
    if ((e.type === 'lootLanded' || e.type === 'pickup') && this.ctx && this.effects) {
      lootChime(this.ctx, this.effects, e.hue === 43, e.type === 'pickup')
      if (e.type === 'pickup') void this.sample('loot_chime', .085)
      this.heard.sfx.add(e.type)
      return
    }
    if (e.type === 'sword_judgment' && this.ctx && this.effects && this.swordWind) {
      judgmentSound(this.ctx, this.effects, this.swordWind, e.age)
      this.heard.sfx.add('sword_judgment')
      return
    }
    if (e.type === 'earthStrike' && (e.source === 'sword_judgment' || s.effects.some(fx =>
      fx.type === 'meteor_cleave' && fx.age === e.age + 18 && fx.x === e.x && fx.z === e.z))) return
    const ctx = this.ctx!, bus = this.effects!, noise = this.swordWind!
    if (soulSound(ctx, bus, noise, e)) {
      this.heard.sfx.add(e.type)
      return
    }
    const contact = e.type === 'hit' || e.type === 'bladeImpact'
    if (contact || e.type === 'enemySlash' || e.type === 'swordWave' || e.type === 'thrust' || e.type === 'heavySlash') {
      const id = contact ? (e.target || e.owner) : (e.source || e.owner)
      const actor = s.enemies.find(a => a.id === id)
      if (actor && guardians.has(actor.kind)) {
        const at = contact && (e.emphasis === 'heavy' || e.emphasis === 'break')
          ? bladeAccent(ctx, bus, noise, e.emphasis) : ctx.currentTime
        const dx = actor.x - s.player.x, dz = actor.z - s.player.z, facing = s.player.facing
        const pan = .72 * (Math.sin(facing) * dz - Math.cos(facing) * dx) / Math.max(2, Math.hypot(dx, dz))
        weaponSound(ctx, bus, noise, at, actor.kind, contact, s.bossPhase === 2, pan)
        if (contact && actor.kind !== 'sentinel')
          void this.sample(this.replacements.sfx.hit_flesh_armor ? 'hit_flesh_armor' : 'hit', impactLevel * .32, at)
        else if (e.type === 'heavySlash')
          void this.sample(this.replacements.sfx.heavy_slash_whoosh ? 'heavy_slash_whoosh' : 'swing', .20, at)
        this.heard.sfx.add(actor.kind + (contact ? 'Impact' : 'Slash'))
        return
      }
    }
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
      footfall(this.ctx, this.effects, this.swordWind, e, weatherOf(s))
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
      )[e.type]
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
    const weather = weatherOf(s)
    if (weather !== this.weather) void this.setWeather(weather)
    if (s.serial < this.lastFx) this.lastFx = -1
    // One display frame can span six simulation ticks on a busy GPU.
    if (playEffects) for (const e of s.effects) if (e.id > this.lastFx && e.age <= 6) this.event(e, s)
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
      if (this.ambience?.weather === weather) {
        const level = this.ambience.gain.gain, now = this.ctx.currentTime
        level.cancelAndHoldAtTime(now)
        level.linearRampToValueAtTime(weatherLevel(musicMode), now + .75)
      }
      for (const [id, l] of this.loops)
        if (id !== musicMode && !l.element.paused && l.pauseTimer === undefined) {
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
