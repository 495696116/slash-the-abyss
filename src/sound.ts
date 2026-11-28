import type { Effect, World } from './types'
export class Sound {
  muted = false
  private ctx: AudioContext | null = null
  private out: GainNode | null = null
  private rain: GainNode | null = null
  private noise: AudioBuffer | null = null
  private beat = -1
  private lastFx = -1
  constructor() {
    try {
      this.muted = localStorage.getItem('zy-muted') === '1'
    } catch {}
  }
  unlock() {
    if (!this.ctx) {
      try {
        const ctx = new AudioContext()
        this.ctx = ctx
        const out = ctx.createGain(),
          limit = ctx.createDynamicsCompressor()
        limit.threshold.value = -14
        limit.ratio.value = 6
        out.gain.value = this.muted ? 0 : 0.54
        out.connect(limit).connect(ctx.destination)
        this.out = out
        this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
        const arr = this.noise.getChannelData(0)
        let n = 7841,
          brown = 0
        for (let i = 0; i < arr.length; i++) {
          n = (Math.imul(n, 1664525) + 1013904223) >>> 0
          const white = (n / 4294967296) * 2 - 1
          brown = (brown + 0.029 * white) / 1.029
          arr[i] = white * 0.55 + brown * 2.15
        }
        const rain = ctx.createBufferSource(),
          filter = ctx.createBiquadFilter(),
          gain = ctx.createGain()
        rain.buffer = this.noise
        rain.loop = true
        filter.type = 'lowpass'
        filter.frequency.value = 3600
        gain.gain.value = 0.062
        rain.connect(filter).connect(gain).connect(out)
        rain.start()
        this.rain = gain
      } catch {
        return
      }
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {})
  }
  toggle() {
    this.unlock()
    this.muted = !this.muted
    if (this.ctx && this.out)
      this.out.gain.setTargetAtTime(this.muted ? 0 : 0.54, this.ctx.currentTime, 0.024)
    try {
      localStorage.setItem('zy-muted', this.muted ? '1' : '0')
    } catch {}
  }
  private tone(
    freq: number,
    end: number,
    dur: number,
    vol: number,
    type: OscillatorType = 'sine',
    delay = 0
  ) {
    if (!this.ctx || !this.out || this.muted) return
    const c = this.ctx,
      t = c.currentTime + delay,
      o = c.createOscillator(),
      g = c.createGain()
    o.type = type
    o.frequency.setValueAtTime(freq, t)
    o.frequency.exponentialRampToValueAtTime(Math.max(12, end), t + dur)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    o.connect(g).connect(this.out)
    o.start(t)
    o.stop(t + dur + 0.015)
    o.onended = () => {
      o.disconnect()
      g.disconnect()
    }
  }
  private hiss(freq: number, end: number, dur: number, vol: number) {
    if (!this.ctx || !this.out || !this.noise || this.muted) return
    const c = this.ctx,
      t = c.currentTime,
      n = c.createBufferSource(),
      f = c.createBiquadFilter(),
      g = c.createGain()
    n.buffer = this.noise
    f.type = 'bandpass'
    f.Q.value = 0.9
    f.frequency.setValueAtTime(freq, t)
    f.frequency.exponentialRampToValueAtTime(end, t + dur)
    g.gain.setValueAtTime(vol, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    n.connect(f).connect(g).connect(this.out)
    n.start()
    n.stop(t + dur + 0.02)
    n.onended = () => {
      n.disconnect()
      f.disconnect()
      g.disconnect()
    }
  }
  private event(e: Effect) {
    if (e.type === 'ignition') {
      this.tone(82, 36, 1.1, 0.52, 'triangle')
      this.tone(294, 440, 0.84, 0.21, 'sine', 0.12)
      this.hiss(430, 2500, 0.73, 0.34)
    } else if (e.type === 'rushTell') {
      this.tone(720, 540, 0.14, 0.13, 'triangle')
    } else if (e.type === 'thrust') {
      this.hiss(3720, 280, 0.23, 0.51)
    } else if (e.type === 'swordWave') {
      this.hiss(1950, 88, 0.49, 0.58)
      this.tone(180, 37, 0.53, 0.53)
    } else if (e.type === 'parry' || e.type === 'execute') {
      for (const [i, hz] of [472, 713, 1241, 1921].entries())
        this.tone(hz, hz * 0.986, 0.67 - i * 0.084, 0.27 / (1 + i * 0.52))
      this.hiss(6000, 1550, 0.15, 0.42)
      this.tone(102, 35, 0.33, 0.51)
    } else if (e.type === 'staff' || e.type === 'meteor_cleave' || e.type === 'recoil') {
      this.tone(132, 28, 0.58, 0.66)
      this.hiss(1680, 100, 0.4, 0.49)
    } else if (e.type === 'hit' || e.type === 'shield') {
      this.hiss(4300, 760, 0.13, 0.46)
      this.tone(183, 47, 0.14, 0.36)
      this.tone(1143, 810, 0.105, 0.12, 'triangle')
    } else if (e.type.includes('lash') || e.type === 'dodge') {
      this.hiss(e.type === 'heavySlash' ? 1990 : 3540, 350, 0.19, 0.37)
    } else if (e.type === 'wound') {
      this.tone(145, 44, 0.27, 0.34, 'triangle')
      this.hiss(940, 180, 0.18, 0.34)
    } else if (
      ['arc', 'thunder_chain', 'frost_nova', 'vortex_pull', 'wave_triple', 'phantom_clone'].includes(
        e.type
      )
    ) {
      this.hiss(410, 5600, 0.36, 0.35)
      this.tone(201, 431, 0.41, 0.18, 'triangle')
    }
  }
  update(s: World) {
    if (!this.ctx) return
    if (s.serial < this.lastFx) this.lastFx = -1
    const newest = s.effects.filter((e) => e.id > this.lastFx && e.age < 4)
    for (const fx of newest.slice(-6)) this.event(fx)
    this.lastFx = s.serial
    this.rain?.gain.setTargetAtTime(s.stage === 3 ? 0.018 : 0.061, this.ctx.currentTime, 0.7)
    if (s.phase !== 'battle') {
      this.beat = -1
      return
    }
    const period = s.stage === 3 && s.bossPhase === 2 ? 18 : [0, 33, 28, 23][s.stage],
      beat = Math.floor(s.stageTick / period)
    if (beat === this.beat) return
    this.beat = beat
    if (beat % 4 === 0) {
      this.tone(98, 32, 0.31, 0.38)
      this.tone([55, 49, 41.2, 46.25][Math.floor(beat / 4) % 4], 39, 0.82, 0.11, 'triangle')
    }
    if (beat % 4 === 2) this.tone(144, 57, 0.2, 0.22)
    if (s.stage >= 2 && beat % 2 === 1) this.hiss(1800, 460, 0.11, 0.13)
    if (s.stage === 3) {
      this.tone(77, 41, 0.15, 0.16, 'triangle', 0.105)
      if (beat % 8 === 0) this.tone(220, 207, 0.85, 0.095)
    }
  }
}
