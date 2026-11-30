const still = '/assets/cutscenes/00-title-still.webp'
const wordmark = '/assets/v2/ui/title-zhanyuan-gold.webp'
const loop = '/assets/cutscenes/00-title-loop.mp4'

// Anchors are in the painting's coordinates, including when the viewport crops it.
const lamps = [
  [0.069, 0.68, 0.074], [0.52, 0.68, 0.071], [0.346, 0.391, 0.062],
  [0.45, 0.492, 0.035], [0.306, 0.518, 0.033], [0.313, 0.471, 0.017]
]
const seal = `<svg class="title-seal" viewBox="0 0 40 40" role="img" aria-label="断刃">
  <path fill="#873b32" d="m2 2 12 .3L27 1l10 1.2 1.2 9.4-.5 15.3.2 10.3-10.7.7-7.7-.6-16.9.5-.3-10.4.6-9.7L1.5 8z"/>
  <g fill="none" stroke="#ddb695" stroke-width="1.3" stroke-linecap="square" stroke-linejoin="round">
  <path opacity=".75" d="M4.7 16.8V4.9l15.1.2 14.8-.6.6 14.2M35.1 21.1l-.1 13.5-14.2-.1-15.5.7-.4-14"/>
  <path d="M7.8 9.3v19.2h9.5M9.6 17.4h6.3m-3.5-8v15m-2.7-13.2 2.8 4.1 3-4.4m-3 7.5-2.7 5.2m2.8-4.2 2.6 3.7M20.5 8.6l-3.2 2.3v9.7c0 3.4-.5 5.1-1 6.7m1.2-11.2h4.3m-2.1 0v14M24.1 10.3h7.8l-.7 17.9-3.2 2.1-1.4-2.3m1-16.8c.3 6.8-1.3 11.5-4.9 15.7m1.5-12.5 4.6 5.1"/>
  </g></svg>`

export class TitleScreen {
  readonly element = document.createElement('section')
  readonly ready: Promise<unknown>
  private plate: HTMLElement
  private canvas: HTMLCanvasElement
  private video: HTMLVideoElement
  private nav: HTMLElement
  private loading: HTMLElement
  private rail: HTMLProgressElement
  private label: HTMLElement
  private buttons: HTMLButtonElement[]
  private context: CanvasRenderingContext2D | null
  private reduce = matchMedia('(prefers-reduced-motion: reduce)')
  private motion = true
  private active = false
  private frame = 0
  private elapsed = 0
  private previous = 0
  private probe?: AbortController
  private probed = false
  private lastWidth = 0
  private lastHeight = 0
  private snow = Array.from({ length: 96 }, () => [Math.random(), Math.random(), Math.random(), Math.random()])
  private embers = Array.from({ length: 24 }, () => [Math.random(), Math.random(), Math.random()])

  constructor(listen: () => void) {
    try { this.motion = localStorage.getItem('zy-title-motion') !== 'off' } catch {}
    this.element.className = 'title-screen'
    this.element.setAttribute('aria-label', '斩渊 · 断刃关')
    this.element.innerHTML = `<div class="title-art" aria-hidden="true">
      <div class="title-plate"><img class="title-distance" src="${still}" alt="" fetchpriority="high">
      <img class="title-foreground" src="${still}" alt="">
      ${lamps.map(([x, y, size], i) => `<i class="title-lamplight" style="left:${x * 100}%;top:${y * 100}%;width:${size * 100}%;animation-delay:-${i * 1.73}s"></i>`).join('')}
      <canvas></canvas></div><video muted loop playsinline preload="none" disablepictureinpicture></video></div>
      <div class="title-grade" aria-hidden="true"></div><div class="title-grain" aria-hidden="true"></div>
      <div class="title-column"><header class="title-identity" hidden>
      <h1><img src="${wordmark}" width="969" height="539" alt="斩渊" fetchpriority="high">${seal}</h1>
      <div class="title-subtitle"><i></i><span>断刃关</span><i></i></div></header>
      <nav class="title-menu" aria-label="山门主菜单" hidden>
      <button type="button" class="current" data-act="start" aria-label="点击踏入山门" aria-describedby="gate-intent"><span>踏入山门</span><small id="gate-intent">初入三劫 · 破执问刀</small></button>
      <button type="button" data-act="trial"><span>自由演武</span></button>
      <button type="button" data-act="codex"><span>断刃宗卷</span></button>
      <button type="button" data-act="settings"><span>音画键位</span></button></nav></div>
      <div class="title-loading" role="status"><progress max="100" value="0" aria-label="山门载入进度"></progress><span>载入山门　0%</span></div>`
    this.plate = this.element.querySelector('.title-plate')!
    this.canvas = this.plate.querySelector('canvas')!
    this.context = this.canvas.getContext('2d')
    this.video = this.element.querySelector('video')!
    this.video.muted = true
    this.nav = this.element.querySelector('nav')!
    this.buttons = [...this.nav.querySelectorAll('button')]
    this.loading = this.element.querySelector('.title-loading')!
    this.rail = this.loading.querySelector('progress')!
    this.label = this.loading.querySelector('span')!
    this.ready = Promise.all([...this.element.querySelectorAll('img')].map((img) => img.decode()))
    for (const button of this.buttons) {
      for (const event of ['pointerenter', 'focus']) button.addEventListener(event, () => this.select(button))
    }
    this.element.addEventListener('click', listen, { capture: true })
    this.video.addEventListener('playing', () => {
      if (this.animating) this.element.classList.add('has-loop')
      this.runSnow()
    })
    for (const event of ['waiting', 'error', 'pause']) this.video.addEventListener(event, () => {
      if (event === 'error') this.video.removeAttribute('src')
      this.element.classList.remove('has-loop')
      this.runSnow()
    })
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && !this.video.hasAttribute('src')) {
        this.probe?.abort()
        this.probed = false
      }
      this.updateMotion()
    })
    this.reduce.addEventListener('change', () => this.updateMotion())
  }

  private select(button: HTMLButtonElement) {
    for (const item of this.buttons) item.classList.toggle('current', item === button)
  }

  key(e: KeyboardEvent) {
    if (this.nav.hidden || e.altKey || e.metaKey || e.ctrlKey) return
    const index = this.buttons.findIndex((button) => button.classList.contains('current'))
    if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
      e.preventDefault()
      const step = e.code === 'ArrowUp' ? -1 : 1
      this.buttons[(index + step + this.buttons.length) % this.buttons.length].focus()
    } else if (e.code === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault()
      if (!e.repeat) this.buttons[Math.max(0, index)].click()
    }
  }

  loadingState(value: number, ready: boolean, error: string) {
    const progress = ready ? 100 : Math.min(99, value)
    const message = error ? '山门资源未能载入，请刷新重试' : '载入山门　' + progress + '%'
    if (this.label.textContent !== message) this.label.textContent = message
    if (this.rail.value !== progress) this.rail.value = progress
    if (this.loading.hidden !== ready) {
      this.nav.hidden = !ready
      this.element.querySelector('header')!.hidden = !ready
      this.loading.hidden = ready
    }
  }

  setActive(visible: boolean) {
    if (visible === this.active) return
    this.active = visible
    if (!visible) {
      this.probe?.abort()
      this.probed = false
      this.select(this.buttons[0])
    }
    this.updateMotion()
  }

  get moves() { return this.motion && !this.reduce.matches }
  get systemStill() { return this.reduce.matches }
  toggleMotion() {
    this.motion = !this.motion
    try { localStorage.setItem('zy-title-motion', this.motion ? 'on' : 'off') } catch {}
    this.updateMotion()
  }
  private get animating() { return this.active && !document.hidden && this.moves }

  private async findLoop() {
    const controller = new AbortController()
    this.probe = controller
    this.probed = true
    try {
      const response = await fetch(loop, { method: 'HEAD', cache: 'no-store', signal: controller.signal })
      // Static SPA hosts may answer a missing file with a successful HTML fallback.
      const type = response.headers.get('Content-Type') || ''
      if (controller.signal.aborted) return
      if (response.ok ? /html|json/i.test(type) : ![405, 501].includes(response.status)) return
      this.video.src = loop
      if (this.animating) await this.video.play()
    } catch { /* The painting stays live if video is unavailable or autoplay is denied. */ }
  }

  private updateMotion() {
    this.element.classList.toggle('animate-title', this.animating)
    this.video.autoplay = this.animating
    if (!this.animating) {
      this.video.pause()
      this.element.classList.remove('has-loop')
      this.context?.clearRect(0, 0, this.canvas.width, this.canvas.height)
    } else if (this.video.getAttribute('src')) {
      void this.video.play().catch(() => {})
    } else if (!this.probed) {
      void this.findLoop()
    }
    this.runSnow()
  }

  private runSnow() {
    cancelAnimationFrame(this.frame)
    this.previous = 0
    if (this.context && this.animating && !this.element.classList.contains('has-loop'))
      this.frame = requestAnimationFrame(this.paint)
  }
  private paint = (now: number) => {
    this.frame = requestAnimationFrame(this.paint)
    // Fine snow reads as a continuous field at 30 fps; the menu and camera remain compositor-driven.
    if (this.previous && now - this.previous < 32) return
    this.elapsed += this.previous ? Math.min(0.12, (now - this.previous) / 1000) : 0
    this.previous = now
    const c = this.context!, w = this.plate.clientWidth, h = this.plate.clientHeight
    if (!w || !h) return
    if (w !== this.lastWidth || h !== this.lastHeight) {
      const ratio = Math.min(devicePixelRatio, 1.5, 2560 / w)
      this.canvas.width = Math.round(w * ratio)
      this.canvas.height = Math.round(h * ratio)
      c.setTransform(this.canvas.width / w, 0, 0, this.canvas.height / h, 0, 0)
      this.lastWidth = w
      this.lastHeight = h
    }
    c.clearRect(0, 0, w, h)
    const t = this.elapsed, unit = w / 1600
    c.lineCap = 'round'
    this.snow.forEach(([u, v, speed, phase], i) => {
      const near = i < 23, depth = near ? 2.6 : 1
      const wind = t * (0.013 + speed * 0.011) * depth
      const x = (1 - ((u + wind + 0.004 * Math.sin(t * 0.7 + phase * 8) + 1) % 1)) * w
      const y = ((v + wind * 1.29) % 1) * h
      const length = (near ? 3.1 + speed * 4 : 0.6 + speed) * unit
      c.strokeStyle = `rgba(207,222,230,${(near ? 0.12 : 0.16) + phase * 0.18})`
      c.lineWidth = (near ? 1.2 + phase * 0.5 : 0.72) * unit
      c.beginPath()
      c.moveTo(x, y)
      c.lineTo(x - length, y + length * 0.72)
      c.stroke()
    })
    this.embers.forEach(([offset, drift, life], i) => {
      const [x, y] = lamps[i % 4]
      const age = (offset + t * (0.16 + 0.1 * life)) % 1
      const px = w * (x - age * (0.018 + drift * 0.047) + 0.002 * Math.sin(age * 12 + i))
      const py = h * (y - age * (0.042 + life * 0.061))
      c.fillStyle = `rgba(248,${Math.round(117 + (1 - age) * 65)},71,${Math.sin(age * Math.PI) * 0.81})`
      c.beginPath()
      c.ellipse(px, py, (0.65 + drift * 1.35) * unit, 0.75 * unit, -0.45, 0, Math.PI * 2)
      c.fill()
    })
  }
}
