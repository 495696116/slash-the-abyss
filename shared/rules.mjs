export const shapes = [
  'wave_triple',
  'vortex_pull',
  'phantom_clone',
  'thunder_chain',
  'frost_nova',
  'meteor_cleave'
]
export const triggers = ['combo_finisher', 'on_dodge', 'on_parry', 'active_skill']
/** @type {Record<string,[string,number,number,number,number]>} */
const styles = {
  wave_triple: ['绯隙三叠', 349, 6.4, 1.7, 0],
  vortex_pull: ['玄渊引星', 267, 5.7, 0.2, 3.8],
  phantom_clone: ['踏影惊雷', 204, 3.8, 1.8, 0],
  thunder_chain: ['九霄贯雷', 265, 7, 1.1, 0],
  frost_nova: ['霜轮渡厄', 192, 4.9, 1.5, 0],
  meteor_cleave: ['陨日开山', 34, 4.8, 2.6, 0]
}
export const blankStats = () => ({
  lightAttackCount: 0,
  heavyAttackCount: 0,
  greedyHitTaken: 0,
  dodgeCount: 0,
  parrySuccessCount: 0,
  parryAttemptCount: 0,
  backstabRatio: 0,
  clearTimeSec: 0,
  hpRemainingPct: 100,
  dodgeLeft: 0,
  dodgeRight: 0,
  landedCount: 0,
  backHits: 0
})
export const initialMind = () => ({ concern: 85, approval: 12, memory: [], flaw: 'untested' })
const finite = (value, fallback, min, max) =>
  Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback
const short = (value, fallback, max) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : fallback
const four = (value, fallback) =>
  typeof value === 'string' && /^[\u3400-\u9fff]{4}$/u.test(value) ? value : fallback
const oneOf = (value, values, fallback) => (values.includes(value) ? value : fallback)
export function cleanStats(input = {}) {
  const out = blankStats()
  for (const key of Object.keys(out))
    out[key] = finite(
      input?.[key],
      out[key],
      0,
      key === 'backstabRatio' ? 1 : key === 'hpRemainingPct' ? 100 : 100000
    )
  return out
}
export function localSoul(text = '') {
  text = String(text).slice(0, 160)
  const shape = /吸|引力|黑洞|漩|涡|聚/.test(text)
    ? 'vortex_pull'
    : /影|分身|幻身/.test(text)
      ? 'phantom_clone'
      : /冰|霜|冻|雪/.test(text)
        ? 'frost_nova'
        : /连锁|雷|电|链/.test(text)
          ? 'thunder_chain'
          : /陨|重劈|天火|坠|山/.test(text)
            ? 'meteor_cleave'
            : 'wave_triple'
  const trigger = /闪|躲|踏影/.test(text)
    ? 'on_dodge'
    : /弹反|格挡|架刀/.test(text)
      ? 'on_parry'
      : /连招|三刀|收势|第三刀/.test(text)
        ? 'combo_finisher'
        : 'active_skill'
  const [name, baseHue, radius, knockback, pull] = styles[shape]
  const hue = /绯|红|血/.test(text) ? 347 : /蓝|苍/.test(text) ? 201 : /金|阳/.test(text) ? 38 : baseHue
  return { name, shape, trigger, hue, radius, knockback, pull, intent: text, source: 'local' }
}
export function validateSoul(raw, fallback) {
  if (!raw || !shapes.includes(raw.shape) || !triggers.includes(raw.trigger)) return fallback
  const defaults = styles[raw.shape]
  return {
    name: four(raw.name, defaults[0]),
    shape: raw.shape,
    trigger: raw.trigger,
    hue: finite(raw.hue, defaults[1], 0, 359),
    radius: finite(raw.radius, defaults[2], 2.8, 8),
    knockback: finite(raw.knockback, defaults[3], 0, 3),
    pull: finite(raw.pull, defaults[4], 0, 4),
    intent: fallback.intent,
    source: 'modelscope'
  }
}
function flawOf(s) {
  if (s.dodgeCount >= Math.max(3, s.parryAttemptCount * 2)) return 'roll'
  if (s.greedyHitTaken > 0 || s.lightAttackCount >= Math.max(5, s.heavyAttackCount * 3)) return 'greed'
  if (s.parrySuccessCount >= 2) return 'parry'
  return 'distance'
}
export function localJudge(input = {}) {
  const stage = Math.round(finite(input.stage, 1, 1, 3))
  const s = cleanStats(input.stats)
  const previous = (Array.isArray(input.history) ? input.history : []).slice(-3).map(cleanStats)
  const old = input.mind || initialMind()
  const flaw = flawOf(s)
  const firstFlaw = previous.length ? flawOf(previous[0]) : flaw
  const oldFlaw = oneOf(old.flaw, ['roll', 'greed', 'parry', 'distance'], firstFlaw)
  const improved =
    oldFlaw === 'roll'
      ? s.parrySuccessCount > (previous[0]?.parrySuccessCount || 0) ||
        s.dodgeCount < (previous[0]?.dodgeCount || 0)
      : oldFlaw === 'greed'
        ? s.greedyHitTaken < (previous[0]?.greedyHitTaken || 0) ||
          s.heavyAttackCount > (previous[0]?.heavyAttackCount || 0)
        : s.hpRemainingPct >= (previous[0]?.hpRemainingPct || 60) ||
          s.backstabRatio > (previous[0]?.backstabRatio || 0)
  const grade = Math.min(
    16,
    Math.floor(s.hpRemainingPct / 11) + s.parrySuccessCount * 2 + Math.floor(s.backstabRatio * 8)
  )
  const concern = Math.round(
    finite(old.concern, 85, 0, 100) - (stage === 3 ? 18 : 6) - grade / 2 + Math.min(8, s.greedyHitTaken)
  )
  const approval = Math.round(
    finite(old.approval, 12, 0, 100) + 16 + grade / 2 + (stage > 1 && improved ? 6 : 0)
  )
  const observations = {
    roll: `脚下倒快，滚了${s.dodgeCount}次，刀上却只接住${s.parrySuccessCount}招。雷池一合，你还往哪里躲？`,
    greed: s.greedyHitTaken
      ? `轻刀出了${s.lightAttackCount}次，收势前吃了${s.greedyHitTaken}记。你舍不得停的那一刀，会要你的命。`
      : `轻刀出了${s.lightAttackCount}次，重手只用${s.heavyAttackCount}回。给它披上反震甲，你还敢递第三刀吗？`,
    parry: `接住${s.parrySuccessCount}招便敢站桩？人间的邪祟，可不会都从正面来。`,
    distance: `重刀${s.heavyAttackCount}次，余血${Math.round(s.hpRemainingPct)}%。别光盯刀尖，看它肩头。`
  }
  const memory = [
    ...(Array.isArray(old.memory) ? old.memory.filter((v) => typeof v === 'string').slice(-2) : []),
    `第${stage}劫轻${s.lightAttackCount}重${s.heavyAttackCount}，弹反${s.parrySuccessCount}，贪刀伤${s.greedyHitTaken}。`
  ]
  const total = [...previous, s]
  const sums = (key) => total.reduce((sum, a) => sum + a[key], 0)
  const title =
    sums('parrySuccessCount') >= 3
      ? '照胆鸣金'
      : sums('heavyAttackCount') >= sums('lightAttackCount')
        ? '断岳开天'
        : sums('dodgeCount') >= 7
          ? '踏影渡渊'
          : '绯刃惊鸿'
  return {
    source: 'local',
    dialogue:
      stage === 1
        ? observations[flaw]
        : stage === 2
          ? `上回我记着你${{ roll: '只顾闪身', greed: '贪那一刀', parry: '喜迎正锋', distance: '惜身远走' }[oldFlaw]}。${improved ? '这一阵总算学进去了。' : '那处破绽，师父亲自来讨。'}${observations[flaw]}`
          : '刀停在咽前三分，你终于懂得何时收手了。',
    mind: { concern: finite(concern, 65, 0, 100), approval: finite(approval, 60, 0, 100), memory, flaw },
    law: {
      arenaShrinkLightning: flaw !== 'greed',
      thornsCounterAura: flaw === 'greed',
      primaryEnemy: flaw === 'greed' ? 'storm_brute' : 'shield_guard'
    },
    boss: {
      feintParryRate: Math.min(
        0.65,
        0.12 +
          sums('greedyHitTaken') * 0.045 +
          (sums('lightAttackCount') / Math.max(30, 5 * sums('heavyAttackCount') + 40)) * 0.12
      ),
      dashInterceptSide:
        sums('dodgeLeft') > sums('dodgeRight')
          ? 'left'
          : sums('dodgeRight') > sums('dodgeLeft')
            ? 'right'
            : 'center',
      aggressionTempo: Math.min(1.55, 0.93 + sums('parrySuccessCount') * 0.025 + s.hpRemainingPct / 280)
    },
    title,
    analysis: `三劫留痕，轻刀${sums('lightAttackCount')}次、破势重斩${sums('heavyAttackCount')}次、完美弹反${sums('parrySuccessCount')}次。${title === '照胆鸣金' ? '敢在刀锋相接时守住半寸，才有递出下一刀的从容。' : '那柄旧刀记住了你的步法，往后的路，该由你替它开。'}`
  }
}
export function validateJudge(raw, fallback) {
  if (!raw || typeof raw.dialogue !== 'string' || !raw.mind || !raw.law || !raw.boss) return fallback
  const f = fallback,
    m = raw.mind,
    l = raw.law,
    b = raw.boss
  const bool = (x, d) => (typeof x === 'boolean' ? x : d)
  return {
    ...f,
    source: 'modelscope',
    dialogue: short(raw.dialogue, f.dialogue, 190),
    mind: {
      ...f.mind,
      concern: Math.round(finite(m.concern, f.mind.concern, 0, 100)),
      approval: Math.round(finite(m.approval, f.mind.approval, 0, 100)),
      memory: [...f.mind.memory.slice(0, -1), short(m.summary, f.mind.memory.at(-1), 100)]
    },
    law: {
      arenaShrinkLightning: bool(l.arenaShrinkLightning, f.law.arenaShrinkLightning),
      thornsCounterAura: bool(l.thornsCounterAura, f.law.thornsCounterAura),
      primaryEnemy: oneOf(l.primaryEnemy, ['shield_guard', 'storm_brute'], f.law.primaryEnemy)
    },
    boss: {
      feintParryRate: finite(b.feintParryRate, f.boss.feintParryRate, 0.05, 0.7),
      dashInterceptSide: oneOf(
        b.dashInterceptSide,
        ['left', 'right', 'center'],
        f.boss.dashInterceptSide
      ),
      aggressionTempo: finite(b.aggressionTempo, f.boss.aggressionTempo, 0.8, 1.6)
    },
    title: four(raw.title, f.title),
    analysis: short(raw.analysis, f.analysis, 180)
  }
}
