import { randomStream } from './route'
import type { Slot } from './cutscenes'
import type { SceneAudio } from './scene-audio'

const focus = { intro: [36, 53], brothers: [62, 54], draw: [62, 54], gate: [34, 59] }
const duration = 8.65

// Two exposures of the same painting move at different rates. A feathered foreground
// mask follows each composition, and a third, camera-space layer carries the weather.
export class PaintedScene {
  readonly frame = document.createElement('div')
  private sky = new Image()
  private near = new Image()
  private particles = document.createElement('canvas')
  private context = this.particles.getContext('2d')!
  private started = 0
  private raf = 0
  private stopped = false
  private burst = false
  private flakes: number[][] = []

  constructor(private slot: Slot, still: string, private audio: SceneAudio) {
    this.frame.className = 'paint-frame paint-' + slot
    this.sky.className = 'paint-far'
    this.near.className = 'paint-near'
    this.sky.alt = this.near.alt = ''
    this.sky.src = this.near.src = still
    this.near.style.maskImage =
      'radial-gradient(ellipse 30% 65% at ' +
      focus[slot][0] +
      '% ' +
      focus[slot][1] +
      '%, black 39%, transparent 92%)'
    audio.caption.classList.add('paint-caption')
    this.frame.append(this.sky, this.near, this.particles, audio.caption)
    const rnd = randomStream(317 + slot.length)
    this.flakes = Array.from({ length: slot === 'draw' ? 118 : 76 }, () => [rnd(), rnd(), rnd(), rnd()])
  }
  async play(onDissolve: () => void, onFailure: () => void) {
    try {
      await this.sky.decode()
    } catch {
      if (!this.stopped) onFailure()
      return
    }
    if (this.stopped) return
    this.audio.start()
    this.started = performance.now()
    let width = 0,
      height = 0
    const paint = (now: number) => {
      if (this.stopped) return
      const t = (now - this.started) / 1000,
        u = Math.min(1, t / duration)
      this.frame.dataset.elapsed = t.toFixed(2)
      const w = this.frame.clientWidth,
        h = this.frame.clientHeight
      if (w !== width || h !== height) {
        width = this.particles.width = w
        height = this.particles.height = h
      }
      const drawing = this.slot === 'draw',
        fire = this.slot === 'gate' || drawing
      const strike = drawing ? Math.max(0, 1 - Math.abs(t - duration * 0.77) * 6.5) : 0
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
        this.audio.drawBlade()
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
      if (t >= duration && this.audio.finished) {
        onDissolve()
        return
      }
      this.raf = requestAnimationFrame(paint)
    }
    this.raf = requestAnimationFrame(paint)
  }
  stop() {
    this.stopped = true
    cancelAnimationFrame(this.raf)
  }
}
