import { randomStream } from './route'
import { dialogueMix } from './beats'
import type { Presentation, Slot } from './cutscenes'

const chapters = {
  intro: { lines: ['m_intro_1'], bed: 'bgm_explore', focus: [36, 53] },
  brothers: { lines: ['b1_intro', 'b2_intro'], bed: 'bgm_brothers', focus: [62, 54] },
  draw: { lines: ['m_phase1_start'], bed: 'bgm_boss', focus: [62, 54] },
  gate: { lines: ['m_defeat_1', 'm_defeat_2'], bed: 'bgm_explore', focus: [34, 59] }
}
const musicLevel = 0.19
type Track = {
  element?: HTMLAudioElement
  role: string
  text: string
  duration: number
  start: number
  end: number
  offset: number
}

// Two exposures of the same painting move at different rates. A feathered foreground
// mask follows each composition, and a third, camera-space layer carries the weather.
export class PaintedScene {
  readonly frame = document.createElement('div')
  private sky = new Image()
  private near = new Image()
  private particles = document.createElement('canvas')
  private subtitle = document.createElement('div')
  private speaker = document.createElement('small')
  private line = document.createElement('span')
  private context = this.particles.getContext('2d')!
  private voices: Track[] = []
  private bed?: HTMLAudioElement
  private speaking = new Set<HTMLAudioElement>()
  private voiceEvents = new AbortController()
  private targetVolume = musicLevel
  private volumeFrame = 0
  private cue?: HTMLAudioElement
  private current = -1
  private started = 0
  private raf = 0
  private stopped = false
  private burst = false
  private duration = 9.45
  private rate = 1
  private flakes: number[][] = []

  constructor(
    private slot: Slot,
    still: string,
    private assets: Presentation,
    private muted: () => boolean,
    private heard: (url: string) => void
  ) {
    const chapter = chapters[slot]
    this.frame.className = 'paint-frame paint-' + slot
    this.sky.className = 'paint-far'
    this.near.className = 'paint-near'
    this.sky.alt = this.near.alt = ''
    this.sky.src = this.near.src = still
    this.near.style.maskImage =
      'radial-gradient(ellipse 30% 65% at ' +
      chapter.focus[0] +
      '% ' +
      chapter.focus[1] +
      '%, black 39%, transparent 92%)'
    this.subtitle.className = 'paint-caption'
    this.subtitle.setAttribute('aria-live', 'polite')
    this.subtitle.append(this.speaker, this.line)
    this.frame.append(this.sky, this.near, this.particles, this.subtitle)
    const rnd = randomStream(317 + slot.length)
    this.flakes = Array.from({ length: slot === 'draw' ? 118 : 76 }, () => [rnd(), rnd(), rnd(), rnd()])
    const bed = assets.audio.music[chapter.bed]
    if (bed) {
      this.bed = new Audio(bed)
      this.bed.loop = true
      this.bed.volume = musicLevel
    }
    const fx = slot === 'draw' && (assets.audio.sfx.blade_draw || assets.audio.sfx.heavy_slash_whoosh)
    if (fx) {
      this.cue = new Audio(fx)
      this.cue.volume = 0.5
    }
    for (const id of chapter.lines) {
      const url = assets.audio.voice[id],
        info = assets.captions?.[id]
      if (!url && !info) continue
      const element = url ? new Audio(url) : undefined
      if (element) {
        element.preload = 'auto'
        this.watchVoice(element)
      }
      // The closing phrases are separated by recorded breaths in the two long bridge takes.
      const excerpt =
        id === 'b1_intro'
          ? { offset: 5.89, text: '有大师兄守在这座桥上，你一步也别想过去！' }
          : id === 'b2_intro'
            ? { offset: 4.97, text: '也比看你死在渊魔嘴里强！拔刀吧！' }
            : null
      this.voices.push({
        element,
        role: info?.role || '',
        text: excerpt?.text || info?.text || '',
        duration: (info?.duration || 4.2) - (excerpt?.offset || 0),
        offset: excerpt?.offset || 0,
        start: 0,
        end: 0
      })
    }
  }
  watchVoice(element: HTMLAudioElement) {
    if (!this.bed || this.stopped) return
    const options = { signal: this.voiceEvents.signal }
    element.addEventListener('playing', () => {
      this.speaking.add(element)
      this.mixMusic()
    }, options)
    const release = () => {
      this.speaking.delete(element)
      this.mixMusic()
    }
    for (const event of ['ended', 'pause', 'waiting', 'error']) element.addEventListener(event, release, options)
  }
  private mixMusic() {
    const bed = this.bed!
    const volume = musicLevel * (this.speaking.size ? dialogueMix.gain : 1)
    if (volume === this.targetVolume) return
    this.targetVolume = volume
    cancelAnimationFrame(this.volumeFrame)
    const start = performance.now(), from = bed.volume
    const duration = 1000 * (this.speaking.size ? dialogueMix.attack : dialogueMix.release)
    const ramp = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / duration))
      bed.volume = from + (volume - from) * t
      if (t < 1) this.volumeFrame = requestAnimationFrame(ramp)
    }
    this.volumeFrame = requestAnimationFrame(ramp)
  }
  setMuted(value: boolean) {
    for (const el of [this.bed, this.cue, ...this.voices.map((track) => track.element)]) {
      if (el) el.muted = value
    }
  }
  private playAudio(el?: HTMLAudioElement) {
    if (!el) return
    el.muted = this.muted()
    void el
      .play()
      .then(() => this.heard(el.currentSrc || el.src))
      .catch(() => {})
  }
  async play(onDissolve: () => void, onFailure: () => void) {
    try {
      await this.sky.decode()
    } catch {
      if (!this.stopped) onFailure()
      return
    }
    await Promise.all(
      this.voices.map(
        ({ element }) =>
          new Promise<void>((resolve) => {
            if (!element || element.readyState >= 1) return resolve()
            const done = () => {
              clearTimeout(timer)
              element.removeEventListener('loadedmetadata', done)
              resolve()
            }
            const timer = window.setTimeout(done, 600)
            element.addEventListener('loadedmetadata', done, { once: true })
          })
      )
    )
    if (this.stopped) return
    const length = this.voices.reduce((sum, line) => {
      const n = line.element?.duration
      if (n && Number.isFinite(n)) line.duration = Math.max(0.2, n - line.offset)
      return sum + line.duration
    }, 0)
    const gaps = Math.max(0, this.voices.length - 1) * 0.18
    this.rate = Math.max(1, length / (9.02 - gaps))
    let cursor = 0.27
    for (const track of this.voices) {
      track.start = cursor
      track.end = cursor + track.duration / this.rate
      cursor = track.end + 0.18
    }
    this.duration = Math.max(8.65, cursor + 0.37)
    this.playAudio(this.bed)
    this.started = performance.now()
    let width = 0,
      height = 0
    const paint = (now: number) => {
      if (this.stopped) return
      const t = (now - this.started) / 1000,
        u = Math.min(1, t / this.duration)
      this.frame.dataset.elapsed = t.toFixed(2)
      const w = this.frame.clientWidth,
        h = this.frame.clientHeight
      if (w !== width || h !== height) {
        width = this.particles.width = w
        height = this.particles.height = h
      }
      const drawing = this.slot === 'draw',
        fire = this.slot === 'gate' || drawing
      const strike = drawing ? Math.max(0, 1 - Math.abs(t - this.duration * 0.77) * 6.5) : 0
      const pan = (u - 0.5) * (this.slot === 'brothers' ? -1 : 1)
      const kick = strike * Math.sin(t * 87) * 3.2
      this.sky.style.transform =
        'translate(' + pan * 1.7 + '%,' + -u * 0.65 + '%) scale(' + (1.065 + u * 0.046) + ')'
      this.near.style.transform =
        'translate(calc(' +
        pan * 2.55 +
        '% + ' +
        kick +
        'px),' +
        -u * 0.94 +
        '%) scale(' +
        (1.071 + u * 0.058) +
        ')'
      if (strike > 0 && !this.burst) {
        this.burst = true
        this.playAudio(this.cue)
      }
      const c = this.context
      c.clearRect(0, 0, w, h)
      for (const [x0, y0, k, l] of this.flakes) {
        const spark = fire && (this.slot === 'gate' || l > 0.7)
        const x =
          ((x0 + 2 + t * (drawing ? -0.045 : -0.013) * (1 + k) + 0.005 * Math.sin(t * 0.9 + l * 9)) % 1) * w
        const y = ((y0 + 6 + t * (spark ? -0.064 : drawing ? 0.42 : 0.048) * (0.45 + k)) % 1) * h
        c.beginPath()
        if (drawing && !spark) {
          c.strokeStyle = 'rgba(191,207,216,' + (0.09 + k * 0.19) + ')'
          c.lineWidth = 0.65 + k * 0.5
          c.moveTo(x, y)
          c.lineTo(x - 4 - k * 5, y + 9 + k * 19)
          c.stroke()
        } else {
          c.fillStyle = spark
            ? 'rgba(244,165,78,' + (0.22 + k * 0.45) + ')'
            : 'rgba(223,231,232,' + (0.19 + k * 0.5) + ')'
          c.ellipse(
            x,
            y,
            0.6 + k * k * (spark ? 2.9 : 2.8),
            0.7 + k * k * (spark ? 1.1 : 1.7),
            -0.52,
            0,
            Math.PI * 2
          )
          c.fill()
        }
      }
      if (fire) {
        const flare = Math.max(strike * 0.68, Math.pow(Math.max(0, Math.sin(t * 1.44 + 0.9)), 68) * 0.12)
        if (flare > 0.004) {
          const glow = c.createRadialGradient(w * 0.58, h * 0.46, 0, w * 0.58, h * 0.46, w * 0.78)
          glow.addColorStop(0, 'rgba(255,235,203,' + flare + ')')
          glow.addColorStop(1, 'rgba(255,225,179,0)')
          c.fillStyle = glow
          c.fillRect(0, 0, w, h)
        }
      }
      const i = this.voices.findIndex((v) => t >= v.start && t < v.end)
      if (i !== this.current) {
        if (this.current >= 0) this.voices[this.current].element?.pause()
        this.current = i
        if (i >= 0) {
          const v = this.voices[i]
          if (v.element) {
            v.element.currentTime = v.offset
            v.element.playbackRate = this.rate
            this.playAudio(v.element)
          }
          this.speaker.textContent = v.role
        } else this.line.textContent = ''
        this.subtitle.hidden = i < 0
      }
      if (i >= 0) {
        const v = this.voices[i],
          parts = v.text.match(/[^，。！？；……]+[，。！？；……]*/gu) || [v.text]
        const pos =
          v.element && !v.element.paused
            ? (v.element.currentTime - v.offset) / v.duration
            : (t - v.start) / (v.end - v.start)
        let chars = Math.max(0, pos - 0.014) * v.text.length
        const phrase = parts.find((part) => (chars -= part.length) < 0) || parts.at(-1)!
        if (this.line.textContent !== phrase) this.line.textContent = phrase
      }
      if (t >= this.duration) {
        onDissolve()
        return
      }
      this.raf = requestAnimationFrame(paint)
    }
    this.raf = requestAnimationFrame(paint)
  }
  stop() {
    this.stopped = true
    this.voiceEvents.abort()
    this.speaking.clear()
    cancelAnimationFrame(this.volumeFrame)
    if (this.bed) this.bed.volume = musicLevel
    cancelAnimationFrame(this.raf)
    for (const el of [this.bed, this.cue, ...this.voices.map((v) => v.element)]) {
      if (el) {
        el.pause()
        el.removeAttribute('src')
        el.load()
      }
    }
  }
}
