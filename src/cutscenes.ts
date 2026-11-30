import type { AssetMap } from './library'
import type { Phase } from './types'
import { PaintedScene } from './painted-scene'
import { SceneAudio } from './scene-audio'

export type Slot = 'intro' | 'brothers' | 'draw' | 'gate'
export interface Presentation {
  titleLoop?: string
  cutscenes: Partial<Record<Slot, string>>
  stills?: Partial<Record<Slot, string>>
  captions?: Record<string, { role: string; text: string; duration?: number }>
  audio: { music: AssetMap; voice: AssetMap; sfx: AssetMap }
}
let available: Presentation = { cutscenes: {}, audio: { music: {}, voice: {}, sfx: {} } }
async function readPresentation(timeoutMs: number) {
  const response = await fetch('/assets/presentation.json', {
    cache: 'no-store',
    priority: 'high',
    signal: AbortSignal.timeout(timeoutMs)
  })
  if (response.ok) {
    const data = await response.json()
    if (data.audio && data.cutscenes) available = data
  }
  return available
}
export function refreshPresentation(timeoutMs = 2100) {
  return readPresentation(timeoutMs).catch(() => available)
}
// Shader warmup and model downloads share the first navigation with the cast manifest.
export const presentationReady = readPresentation(6000).catch(() => refreshPresentation(3500))

export class CutsceneManager {
  readonly heard = new Set<string>()
  private phase: Phase | null = null
  private pending: { onEnd: () => void } | null = null
  private close: (() => void) | null = null
  private cancel: (() => void) | null = null
  private layer = document.createElement('div')
  private button = document.createElement('button')
  private muteButton = document.createElement('button')
  private applyMute?: (muted: boolean) => void
  syncMute() {
    const muted = this.isMuted()
    this.applyMute?.(muted)
    this.muteButton.textContent = muted ? '开启声音' : '静音'
    this.muteButton.setAttribute('aria-pressed', String(muted))
    this.muteButton.title = this.muteButton.textContent + ' (M)'
  }
  constructor(
    private mix: (active: boolean) => void,
    private isMuted: () => boolean,
    toggleMute?: () => void
  ) {
    this.layer.className = 'pavo-film'
    this.layer.hidden = true
    this.button.textContent = 'Space 跳过'
    this.button.type = 'button'
    this.button.className = 'film-skip'
    this.muteButton.type = 'button'
    this.muteButton.className = 'film-mute'
    this.muteButton.hidden = !toggleMute
    this.muteButton.onclick = () => toggleMute?.()
    this.button.onclick = () => this.skip()
    document.body.append(this.layer)
  }
  get playing() {
    return this.pending !== null || this.cancel !== null
  }
  get assets() {
    return available
  }
  get opaque() {
    return this.playing && !this.layer.hidden && !this.layer.classList.contains('dissolve')
  }
  reset() {
    this.pending = null
    this.cancel?.()
    this.phase = null
  }
  skip() {
    if (this.pending) {
      const { onEnd } = this.pending
      this.pending = null
      onEnd()
      return
    }
    this.close?.()
  }
  async playLatest(slot: Slot, onEnd: () => void) {
    if (this.playing) return
    const ticket = { onEnd }
    this.pending = ticket
    await refreshPresentation()
    if (this.pending !== ticket) return
    this.pending = null
    this.play(slot, onEnd)
  }
  observe(phase: Phase, onEnd: () => void) {
    if (this.phase === phase) return
    this.phase = phase
    const slot =
      phase === 'bridgeIntro' ? 'brothers' : phase === 'draw' ? 'draw' : phase === 'ending' ? 'gate' : null
    if (slot) void this.playLatest(slot, onEnd)
  }
  play(slot: Slot, onEnd: () => void) {
    const url = available.cutscenes[slot],
      still = available.stills?.[slot]
    if (this.playing || (!url && !still)) return false
    const audio = new SceneAudio(slot, available, this.isMuted, url => this.heard.add(new URL(url, location.href).pathname))
    let painting: PaintedScene | undefined
    let video: HTMLVideoElement | null = null
    let timer = 0,
      raf = 0,
      complete = false,
      closed = false
    const stopVideo = () => {
      clearTimeout(timer)
      cancelAnimationFrame(raf)
      if (!video) return
      video.onplaying = video.onwaiting = video.onstalled = video.onerror = video.onended = null
      video.pause()
      video.removeAttribute('src')
      video.load()
      video = null
    }
    const finish = () => {
      if (closed) return
      closed = true
      stopVideo()
      painting?.stop()
      audio.stop()
      this.layer.hidden = true
      this.layer.classList.remove('dissolve')
      this.layer.replaceChildren()
      document.body.classList.remove('pavo-playing', 'pavo-dissolving')
      this.applyMute = undefined
      const uiRoot = document.getElementById('interface')
      if (uiRoot) uiRoot.inert = false
      this.close = this.cancel = null
      this.mix(false)
    }
    const dissolve = () => {
      if (complete || closed) return
      complete = true
      clearTimeout(timer)
      onEnd()
      this.layer.classList.add('dissolve')
      document.body.classList.add('pavo-dissolving')
      timer = window.setTimeout(finish, 400)
    }
    const fallback = () => {
      if (closed || complete || painting) return
      stopVideo()
      if (!still) {
        finish()
        return
      }
      painting = new PaintedScene(slot, still, audio)
      this.layer.dataset.track = 'painting'
      this.layer.replaceChildren(painting.frame, this.button, this.muteButton)
      this.layer.hidden = false
      void painting.play(dissolve, dissolve)
    }
    this.applyMute = (muted) => {
      if (video) video.muted = audio.externalTrack || muted
      audio.setMuted(muted)
    }
    this.syncMute()
    const uiRoot = document.getElementById('interface')
    if (uiRoot) uiRoot.inert = true
    this.close = () => { audio.stop(); dissolve() }
    this.cancel = finish
    this.layer.dataset.slot = slot
    this.mix(true)
    document.body.classList.add('pavo-playing')
    if (!url) {
      fallback()
      return true
    }
    const player = (video = document.createElement('video'))
    if (!player.canPlayType('video/mp4')) {
      fallback()
      return this.playing
    }
    this.layer.dataset.track = 'video'
    this.layer.replaceChildren(player, audio.caption, this.button, this.muteButton)
    player.playsInline = true
    player.preload = 'auto'
    player.muted = audio.externalTrack || this.isMuted()
    const check = () => {
      if (closed || complete || video !== player) return
      if (player.ended || (Number.isFinite(player.duration) && player.duration - player.currentTime <= 0.4)) {
        if (audio.finished) return dissolve()
        // Hold the closing picture until the last complete take, even for a short replacement clip.
        if (!player.paused) player.pause()
      }
      raf = requestAnimationFrame(check)
    }
    const stalled = () => {
      if (complete || closed) return
      clearTimeout(timer)
      timer = window.setTimeout(fallback, 3500)
    }
    player.onplaying = () => {
      if (closed || complete) return
      clearTimeout(timer)
      this.layer.hidden = false
      audio.start()
      cancelAnimationFrame(raf)
      check()
    }
    player.onended = () => { cancelAnimationFrame(raf); check() }
    player.onwaiting = player.onstalled = stalled
    player.onerror = fallback
    stalled()
    player.src = url
    void player.play().catch(fallback)
    return true
  }
}
