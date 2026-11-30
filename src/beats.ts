import type { Actor } from './types'
import type { Presentation, Slot } from './cutscenes'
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
  h_determination: '师父，我想下山。',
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
type LineId = keyof typeof dialogue
const alternateTakes: Record<string, string> = {
  m_s1_greedy: dialogue.m_taunt_1, m_s1_passive: dialogue.m_taunt_2, m_s1_balanced: dialogue.m_act1_clear,
  m_s2_improved: '知道收刀看破绽了。来殿前见我。', m_s2_stubborn: '还是靠蛮劲硬撑。来殿前见我。',
  m_boss_intro_1: '这截断铁，十年没出过鞘了。', m_boss_intro_2: '赢不了我，就留在山上吧。',
  m_boss_phase2: dialogue.m_phase2_roar, m_outro_1: dialogue.m_defeat_1, m_outro_2: dialogue.m_defeat_2,
  d_intro: dialogue.h_determination, d_outro: '弟子记下了。',
  b1_defeated: dialogue.b1_down, b2_defeated: dialogue.b2_down
}
export function speaker(id: string) {
  if (id.startsWith('b1_')) return '沈重山'
  if (id.startsWith('b2_')) return '陆惊鸿'
  return /^[hd]_/.test(id) ? '关门弟子' : '萧断岳'
}

// Sizes identify the shipped cast together with its old transcript. Two takes
// have usable phrases bounded by breaths. Offsets are MPEG frame boundaries:
// master's second sword 0.90–4.19s; the younger brother's farewell 1.28–3.60s.
const archived: Record<string, { size: number; excerpt?: [number, number] }> = {
  b1_cover: { size: 79455 }, b1_down: { size: 130446 }, b1_intro: { size: 325215 },
  b2_down: { size: 168898 }, b2_intro: { size: 285091 }, b2_taunt: { size: 108712 },
  b2_yield: { size: 169734, excerpt: [41839, 116235] }, h_determination: { size: 172242 },
  m_act1_clear: { size: 293450 }, m_intro_2: { size: 305989 }, m_phase1_start: { size: 293450 },
  m_phase2_roar: { size: 207350, excerpt: [29300, 134626] },
  m_taunt_1: { size: 125430 }, m_taunt_2: { size: 160539 }
}
const auditions = new Map<string, { url: string; ready: Promise<string> }>()
async function selectTake(url: string, edit: typeof archived[string]) {
  const [from, end] = edit.excerpt || [0, 1]
  const response = await fetch(url, {
    headers: { Range: `bytes=0-${end - 1}` }, signal: AbortSignal.timeout(3500)
  })
  if (!response.ok) return ''
  const part = response.status === 206
  const size = Number(part ? response.headers.get('Content-Range')?.split('/')[1] : response.headers.get('Content-Length'))
  if (size && size !== edit.size) return url
  const bytes = await response.blob()
  if (!part && bytes.size !== edit.size) return url
  if (!edit.excerpt) return ''
  return URL.createObjectURL(bytes.slice(from, end, 'audio/mpeg'))
}

// The runtime cast and the painted fallback share these subtitles. A replacement
// recording with a revised transcript passes straight through.
export function scoreDialogue(presentation: Presentation) {
  const captions = presentation.captions ??= {}
  const pending: Promise<void>[] = []
  for (const [id, text] of Object.entries({ ...dialogue, ...alternateTakes })) {
    const original = captions[id]
    const voices = presentation.audio.voice, url = voices[id]
    if (url && archived[id] && original && original.text !== text && /[！!]|——/u.test(original.text)) {
      let take = auditions.get(url)
      if (!take) {
        take = { url: '', ready: selectTake(url, archived[id]).catch(() => '') }
        auditions.set(url, take)
        const entry = take
        void take.ready.then((value) => { entry.url = value })
      }
      voices[id] = take.url
      pending.push(take.ready.then((value) => { voices[id] = value }))
    }
    captions[id] = { ...original, role: speaker(id), text }
  }
  return Promise.all(pending).then(() => presentation)
}

export interface FilmCue { from: number; until: number; line: LineId; text?: string }
// Fractions keep the same editorial cuts on a nine-second painting and a longer MP4.
export const filmCues: Record<Slot, FilmCue[]> = {
  intro: [
    { from: 0.035, until: 0.40, line: 'm_intro_1' },
    { from: 0.42, until: 0.77, line: 'm_intro_2' }
  ],
  brothers: [
    { from: 0.025, until: 0.42, line: 'b1_intro' },
    { from: 0.44, until: 0.84, line: 'b2_intro' }
  ],
  draw: [
    { from: 0.03, until: 0.34, line: 'm_phase1_start', text: alternateTakes.m_boss_intro_1 },
    { from: 0.36, until: 0.76, line: 'm_phase1_start', text: alternateTakes.m_boss_intro_2 }
  ],
  gate: [
    { from: 0.64, until: 0.78, line: 'm_defeat_2', text: '去吧，别回头……' },
    { from: 0.78, until: 0.98, line: 'm_defeat_2', text: '替为师看看山下的人间。' }
  ]
}
