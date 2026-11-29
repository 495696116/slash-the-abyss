import type { World } from './types'

const duration = { dodge: 0.16, parry: 0.25, execute: 0.29, final: 0.32 }
const smooth = (x: number) => x * x * (3 - 2 * x)

// Presentation uses wall time. The replay only records the simulation frame of the contact.
export class HighlightClock {
  private cue: World['highlight']
  private elapsed = 0
  strength = 0
  scale = 1
  get finalBlow() {
    return this.cue?.kind === 'final' && this.elapsed < duration.final
  }
  reset() {
    this.cue = undefined
    this.elapsed = this.strength = 0
    this.scale = 1
  }
  update(s: World, dt: number, manual: boolean) {
    const cue = s.highlight
    if (!cue) return this.reset()
    if (cue !== this.cue) {
      this.cue = cue
      this.elapsed = Math.max(0, (s.frame - cue.frame) / 60)
    } else this.elapsed += dt
    if (manual) this.elapsed = (s.frame - cue.frame) / 60
    const u = Math.min(1, this.elapsed / duration[cue.kind])
    const envelope = 1 - smooth(Math.max(0, (u - 0.18) / 0.82))
    const minimum = cue.kind === 'dodge' ? 0.66 : 0.22
    this.scale = manual ? 1 : minimum + (1 - minimum) * (1 - envelope)
    this.strength = envelope * smooth(Math.min(1, (u + 0.035) / 0.15)) * (cue.kind === 'dodge' ? 0.38 : 1)
  }
}
