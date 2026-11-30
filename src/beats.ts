import type { Actor } from './types'
import type { Slot } from './cutscenes'
export const strikes = {
  counter: { frames: 24, impact: 6, slideStart: 0, clipImpact: 0.48 },
  right: { frames: 27, impact: 9, slideStart: 3, clipImpact: 0.43 },
  left: { frames: 29, impact: 9, slideStart: 3, clipImpact: 0.44 },
  triple: { frames: 35, impact: 11, slideStart: 2, clipImpact: 0.51 },
  heavy: { frames: 53, impact: 25, slideStart: 12, clipImpact: 0.56 },
  judgment: { frames: 35, impact: 6, slideStart: 0, clipImpact: 0.49 }
}
export function strikeBeat(a: Actor) {
  if (a.mode === 'counter') return strikes.counter
  return a.mode === 'heavy'
    ? strikes.heavy
    : a.mode === 'execute'
      ? strikes.judgment
      : a.combo === 3
        ? strikes.triple
        : a.combo === 2
          ? strikes.left
          : strikes.right
}

export function perilous(a: Actor) {
  return (
    a.hp > 0 &&
    (a.mode === 'rushAim' ||
      a.mode === 'waveAim' ||
      (a.mode === 'windup' &&
        (a.kind === 'elder' ||
          a.kind === 'storm_brute' ||
          (a.kind === 'master' && a.feint) ||
          (a.kind === 'sentinel' && a.tactic === 2))))
  )
}

export const dialogueMix = { gain: .45, attack: .065, release: .4 }

export const dialogue = {
  m_intro_1: '十年前，为师把一条腿留在了门外。',
  m_intro_2: '走过这三道坎，我替你开门。',
  h_determination: '师父，弟子想下山。',
  m_act1_clear: '刀路稳住了。往前走，你两位师兄在桥上等你。',
  m_taunt_1: '第三刀太急。留一口气，等对手先动。',
  m_taunt_2: '光躲不还手，过不了前面那座桥。',
  b1_intro: '师父少了一条腿，才把你背回山上。回去。',
  b2_intro: '折在师兄刀下，总好过死在关外。得罪了。',
  b1_cover: '退开，别伤他。',
  b2_taunt: '眼睛别只盯着刀尖。',
  b1_down: '二师弟，看他收刀。',
  b2_down: '师兄，我歇一会儿。',
  b1_yield: '刀练成了……过桥吧。',
  b2_yield: '去吧。师父在殿前等你。',
  m_phase1_start: '这截断铁，十年没出过鞘了。赢不了我，就留在山上吧。',
  m_phase2_roar: '接得住七分刀意了……当心下面这一剑。',
  m_defeat_1: '好刀……比为师当年，快了半寸。',
  m_defeat_2: '去吧，别回头……替为师看看山下的人间。'
} as const
export type LineId = keyof typeof dialogue
export const chapterLines = {
  intro: ['m_intro_1', 'm_intro_2'],
  brothers: ['b1_intro', 'b2_intro'],
  draw: ['m_phase1_start'],
  gate: ['m_defeat_1', 'm_defeat_2']
} as const satisfies Record<Slot, readonly LineId[]>
export function speaker(id: string) {
  if (id.startsWith('b1_')) return '沈重山'
  if (id.startsWith('b2_')) return '陆惊鸿'
  return /^[hd]_/.test(id) ? '关门弟子' : '萧断岳'
}
