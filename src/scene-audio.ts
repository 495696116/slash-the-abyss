import { chapterLines, dialogue, dialogueMix, speaker, type LineId } from './beats'
import type { Presentation, Slot } from './cutscenes'

const musicLevel = 0.19
const beds = { intro: 'bgm_explore', brothers: 'bgm_brothers', draw: 'bgm_boss', gate: 'bgm_explore' }
type Take = { id: LineId; role: string; text: string; seconds: number; audio?: HTMLAudioElement }

// The painting and the muted-autoplay fallback use narrated takes. Native movies own their mix.
export class SceneAudio {
  readonly caption = document.createElement('div')
  private role = document.createElement('small')
  private words = document.createElement('span')
  private takes: Take[] = []
  private index = 0
  private current?: Take
  private events = new AbortController()
  private bed?: HTMLAudioElement
  private blade?: HTMLAudioElement
  private timer = 0
  private fade = 0
  private target = musicLevel
  private started = false
  private stopped = false
  private ended = false
  private textOnly = false

  constructor(slot: Slot, cast: Presentation, private muted: () => boolean, private heard: (url: string) => void) {
    this.caption.className = 'film-dialogue'
    this.caption.setAttribute('aria-live', 'polite')
    this.caption.hidden = true
    this.caption.append(this.role, this.words)
    const music = cast.audio.music[beds[slot]]
    if (music) {
      this.bed = new Audio(music)
      this.bed.volume = musicLevel
      this.bed.loop = true
      if (slot === 'brothers') {
        const cue18 = () => {
          if (this.bed && Number.isFinite(this.bed.duration) && this.bed.duration > 32 && this.bed.currentTime < 17.5)
            this.bed.currentTime = 18
        }
        this.bed.addEventListener('loadedmetadata', cue18, { signal: this.events.signal })
        this.bed.addEventListener('timeupdate', cue18, { signal: this.events.signal })
      }
    }
    const blade = slot === 'draw' && (cast.audio.sfx.blade_draw || cast.audio.sfx.heavy_slash_whoosh)
    if (blade) {
      this.blade = new Audio(blade)
      this.blade.volume = .5
    }
    for (const id of chapterLines[slot]) {
      const info = cast.captions?.[id], url = cast.audio.voice[id]
      if (!url && !info) continue
      const take: Take = { id, role: info?.role || speaker(id), text: info?.text || dialogue[id],
        seconds: info?.duration || 4, audio: url ? new Audio(url) : undefined }
      this.takes.push(take)
      const audio = take.audio
      if (!audio) continue
      audio.preload = 'auto'
      const options = { signal: this.events.signal }
      audio.addEventListener('playing', () => {
        if (this.current !== take || this.textOnly) return
        clearTimeout(this.timer)
        this.show(take)
        this.mix(true)
      }, options)
      for (const type of ['waiting', 'pause']) audio.addEventListener(type, () => {
        if (this.current !== take || this.textOnly) return
        this.caption.hidden = true
        this.mix(false)
        if (type === 'waiting') this.buffering(take)
      }, options)
      audio.addEventListener('ended', () => this.finishLine(take), options)
      audio.addEventListener('error', () => this.readSilently(take), options)
    }
    this.ended = !this.takes.length
  }
  get finished() {
    // A long last line can outlive the painting. Let its music return before the dissolve.
    return this.ended && (!this.bed || this.bed.paused || this.bed.volume >= musicLevel - .0001)
  }
  private show(take: Take) {
    this.role.textContent = take.role
    this.words.textContent = take.text
    this.caption.dataset.line = take.id
    this.caption.hidden = false
  }
  private play(element: HTMLAudioElement) {
    element.muted = this.muted()
    return element.play().then(() => { if (!this.stopped) this.heard(element.currentSrc || element.src) })
  }
  setMuted(muted: boolean) {
    for (const el of [this.bed, this.blade, ...this.takes.map(t => t.audio)]) if (el) el.muted = muted
  }
  start() {
    if (this.started || this.stopped) return
    this.started = true
    if (this.bed) void this.play(this.bed).catch(() => {})
    if (this.takes.length) this.timer = window.setTimeout(() => this.next(), 140)
  }
  drawBlade() {
    if (this.blade && !this.stopped) void this.play(this.blade).catch(() => {})
  }
  private next() {
    const take = this.takes[this.index++]
    if (this.stopped || !take) return
    this.current = take
    this.textOnly = false
    if (!take.audio) return this.readSilently(take)
    this.buffering(take)
    void this.play(take.audio).catch(() => this.readSilently(take))
  }
  private buffering(take: Take) {
    clearTimeout(this.timer)
    this.timer = window.setTimeout(() => this.readSilently(take), 3500)
  }
  private readSilently(take: Take) {
    if (this.current !== take || this.textOnly) return
    this.textOnly = true
    clearTimeout(this.timer)
    take.audio?.pause()
    this.mix(false)
    this.show(take)
    this.timer = window.setTimeout(() => this.finishLine(take), 1000 * Math.max(.2, take.seconds - (take.audio?.currentTime || 0)))
  }
  private finishLine(take: Take) {
    if (this.current !== take) return
    clearTimeout(this.timer)
    this.current = undefined
    this.caption.hidden = true
    this.mix(false)
    if (this.index < this.takes.length) this.timer = window.setTimeout(() => this.next(), 130)
    else this.ended = true
  }
  private mix(speaking: boolean) {
    const bed = this.bed, to = musicLevel * (speaking ? dialogueMix.gain : 1)
    if (!bed || this.target === to) return
    this.target = to
    cancelAnimationFrame(this.fade)
    const start = performance.now(), from = bed.volume
    const duration = 1000 * (speaking ? dialogueMix.attack : dialogueMix.release)
    const ramp = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / duration))
      bed.volume = from + (to - from) * t
      if (t < 1) this.fade = requestAnimationFrame(ramp)
    }
    this.fade = requestAnimationFrame(ramp)
  }
  stop() {
    if (this.stopped) return
    this.stopped = true
    this.current = undefined
    this.events.abort()
    clearTimeout(this.timer)
    cancelAnimationFrame(this.fade)
    this.caption.hidden = true
    for (const el of [this.bed, this.blade, ...this.takes.map(t => t.audio)]) {
      if (!el) continue
      el.pause()
      el.removeAttribute('src')
      el.load()
    }
  }
}
