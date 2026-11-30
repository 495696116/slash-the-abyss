import type { AssetMap } from './library'
import type { Phase } from './types'
import { PaintedScene } from './painted-scene'
import { SceneAudio } from './scene-audio'
import { dialogue, speaker, type LineId } from './beats'

export type Slot = 'intro' | 'brothers' | 'draw' | 'gate'
const phaseSlot: Partial<Record<Phase, Slot>> = { bridgeIntro: 'brothers', draw: 'draw', ending: 'gate' }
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

// These are the cuts in the delivered Pavo films, in seconds on the native media clock.
const [drawReveal, drawChallenge] = dialogue.m_phase1_start.split(/(?<=。)/u)
type MovieCue = [number, number, LineId, string?]
const movieCues: Record<Slot, MovieCue[]> = {
  intro: [[0, 4.96, 'm_intro_1'], [4.96, 9, 'm_intro_2']],
  brothers: [[.48, 4.65, 'b1_intro'], [5.68, 10.23, 'b2_intro']],
  draw: [[2.38, 7.18, 'm_phase1_start', drawReveal], [8.55, 11.72, 'm_phase1_start', drawChallenge]],
  gate: [[8.6, 13.92, 'm_defeat_2']]
}
function nativeCaptions(player: HTMLVideoElement, slot: Slot) {
  const caption = document.createElement('div'), role = document.createElement('small'), words = document.createElement('span')
  caption.className = 'film-dialogue'
  caption.hidden = true
  caption.append(role, words)
  const track = player.addTextTrack('captions', '对白', 'zh-CN')
  track.mode = 'hidden'
  for (const [from, to, id, text] of movieCues[slot]) {
    const cue = new VTTCue(from, to, text || dialogue[id])
    cue.id = id
    track.addCue(cue)
  }
  track.oncuechange = () => {
    const cue = track.activeCues?.[0] as VTTCue | undefined
    caption.hidden = !cue
    if (!cue) return
    role.textContent = speaker(cue.id)
    words.textContent = cue.text
    caption.dataset.line = cue.id
  }
  return caption
}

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
  hasScene(phase: Phase) {
    const slot = phaseSlot[phase]
    return !!slot && !!(available.cutscenes[slot] || available.stills?.[slot])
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
    const slot = phaseSlot[phase]
    if (slot) void this.playLatest(slot, onEnd)
  }
  play(slot: Slot, onEnd: () => void) {
    const url = available.cutscenes[slot],
      still = available.stills?.[slot]
    if (this.playing || (!url && !still)) return false
    const cast = available
    const screen = document.createElement('div')
    screen.className = 'film-screen'
    const mount = (picture: HTMLElement, caption: HTMLElement) => {
      if (picture.parentElement !== screen) screen.replaceChildren(picture)
      if (screen.parentElement !== this.layer) this.layer.replaceChildren(screen, caption, this.button, this.muteButton)
      else this.layer.querySelector('.film-dialogue')?.replaceWith(caption)
    }
    const heard = (url: string) => this.heard.add(new URL(url, location.href).pathname)
    let audio: SceneAudio | undefined
    const narration = () => (audio ??= new SceneAudio(slot, cast, this.isMuted, heard))
    let painting: PaintedScene | undefined
    let video: HTMLVideoElement | null = null
    let timer = 0,
      complete = false,
      closed = false
    const stopVideo = () => {
      clearTimeout(timer)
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
      audio?.stop()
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
      painting = new PaintedScene(slot, still, narration())
      this.layer.dataset.track = 'painting'
      mount(painting.frame, narration().caption)
      this.layer.hidden = false
      void painting.play(dissolve, dissolve)
    }
    this.applyMute = (muted) => {
      if (video) video.muted = !!audio || muted
      audio?.setMuted(muted)
    }
    this.syncMute()
    const uiRoot = document.getElementById('interface')
    if (uiRoot) uiRoot.inert = true
    this.close = () => { video?.pause(); audio?.stop(); dissolve() }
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
    mount(player, nativeCaptions(player, slot))
    player.playsInline = true
    player.preload = 'auto'
    player.muted = this.isMuted()
    const stalled = () => {
      if (complete || closed) return
      clearTimeout(timer)
      timer = window.setTimeout(fallback, 3500)
    }
    player.onplaying = () => {
      if (closed || complete) return
      clearTimeout(timer)
      this.layer.hidden = false
      heard(url)
      audio?.start()
    }
    player.onended = dissolve
    player.onwaiting = player.onstalled = stalled
    player.onerror = fallback
    stalled()
    player.src = url
    void player.play().catch((error: DOMException) => {
      if (closed || complete || video !== player) return
      if (error.name !== 'NotAllowedError' || player.muted) return fallback()
      player.muted = true
      const dubbed = narration()
      mount(player, dubbed.caption)
      void player.play().catch(fallback)
    })
    return true
  }
}
