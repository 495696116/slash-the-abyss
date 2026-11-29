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
// Score independent images and motions across every school before choosing a form.
const schools = {
  wave_triple: [
    '三叠|三道|剑气|刀浪|剑浪|荡开|涟漪|潮汐|层叠',
    '波|浪|叠|涛|潮|锋刃',
    /(?:向前|往前|横向).*(?:荡|涌|推)/u,
    [
      '流芳三叠',
      '逐水回澜',
      '分潮叠浪',
      '清商度曲',
      '折柳横江',
      '回雪浮舟',
      '三折鸣泉',
      '飞花过浦',
      '叩石惊涛',
      '卷帘听潮',
      '照浦千纹',
      '层澜送月'
    ]
  ],
  vortex_pull: [
    '黑洞|引力|漩涡|旋涡|吸入|卷入|吞噬|聚拢|吸拢|扯聚|拽回|卷向中心|收势聚敌|吸附',
    '吸|引|涡|聚|旋|拢',
    /(?:向内|中心|一处).*(?:聚|收|拢)|(?:拉|拖|扯|拽).*(?:近|回)|(?:拢|聚|吸|卷).*(?:一处|中心|一起)/u,
    [
      '归墟引渡',
      '抱月回旋',
      '纳海沉星',
      '牵丝引渡',
      '百川归壑',
      '卷云抱石',
      '束潮归井',
      '收江入袖',
      '拢雾藏锋',
      '挽澜扣月',
      '回涡缚影',
      '坠星入渊'
    ]
  ],
  phantom_clone: [
    '分身|残影|雷影|替身|幻身|踏影|留影|影分身|幻影',
    '影|幻|身',
    /(?:闪避|闪身|遁去).*(?:留|化|现)|留下.*影/u,
    [
      '移形换步',
      '借影分光',
      '回身渡影',
      '穿帘留燕',
      '凌波错影',
      '浮香换骨',
      '踏烟寻隙',
      '掩月藏身',
      '惊鸿过雪',
      '折光随步',
      '流萤照影',
      '空枝挂衣'
    ]
  ],
  thunder_chain: [
    '连锁|雷电|雷霆|雷链|闪电|电弧|传导|引雷',
    '雷|电|链|霆',
    /(?:逐个|依次|相邻|敌间).*(?:跳|连|贯|传)/u,
    [
      '引雷贯脉',
      '惊蛰连霆',
      '走电穿云',
      '落星鸣铁',
      '振铎惊山',
      '隔岸传霆',
      '飞霆接木',
      '霹雳穿庭',
      '鸣金渡水',
      '流电追锋',
      '奔雷叩阙',
      '九霄传响'
    ]
  ],
  frost_nova: [
    '寒霜|冰莲|冻结|冰霜|冰封|寒冰|霜轮|冰环|凝冰|结冰',
    '冰|霜|冻|雪|寒',
    /(?:四周|四面|一圈|环身|向外).*(?:冰|冻|凝)|(?:冰|霜|冻).*四周/u,
    [
      '照雪凝轮',
      '一夜封江',
      '素练回环',
      '玉壶抱月',
      '琼枝结雾',
      '六出回风',
      '镜湖凝碧',
      '冷蕊开霜',
      '寒汀落雁',
      '素月封川',
      '冰轮照骨',
      '碎玉沉潭'
    ]
  ],
  meteor_cleave: [
    '陨火|重劈|天火|坠落|劈山|开山|重斩|陨石|孤烟|大漠',
    '陨|劈|坠|山|岳',
    /(?:自上|当头|从天|自天).*(?:落|砸|斩|劈)/u,
    [
      '裂漠重斩',
      '坠日开山',
      '劈岳沉锋',
      '断崖沉璧',
      '落照劈石',
      '崩云撼岳',
      '折峰坠火',
      '石破惊鸿',
      '一刃分峦',
      '举鼎斩蛟',
      '摧关落铁',
      '悬日沉沙'
    ]
  ]
}
const utf8 = new TextEncoder()
function intentHash(text) {
  let hash = 2166136261
  for (const byte of utf8.encode(text)) hash = Math.imul(hash ^ byte, 16777619)
  return hash >>> 0
}
const triggerRoots = {
  active_skill: '手动|主动|按键|按下',
  on_dodge: '闪避|闪身|躲避|躲开|躲|踏影',
  on_parry: '弹反|格挡|架刀|招架',
  combo_finisher: '连招|三刀|收势|第三刀|终结|收招|连斩终式'
}
function intentClauses(text) {
  // Adjacent negators cancel; two prohibitions joined with “也” still prohibit both images.
  const normalized = text
    .replace(/非要|非得|不但/gu, '')
    .replace(
      /(?:不是|并非|并不是|并没有|没有|不能|不得|不可能|不想|不要|不愿|非|不)(?:真的?|说|再|完全|毫)?(?:不想|不要|不用|无需|不靠|没有|不愿|不|无)/gu,
      ''
    )
  return (
    normalized
      .split(
        /[，,。；;！!？?\s]+|(?=只想|只要|只让|但|却|而是|而非|唯有|实际是|也能|仍可|(?:也|且|并)(?:不要|不想|不用|拒绝|别|勿|莫))/u
      )
      // Remove only the casting condition or protected target. A later veto still counts.
      .map((clause) =>
        clause
          .replace(/(?:别|不要|勿|莫)忘(?:了|记)?|(?:无需|不用|不必)(?:手动)?(?:瞄准|蓄力)/gu, '')
          .replace(/(?:不要|别|勿|莫)(?:对|向|朝|给|让|把)(?:自己|队友).*$/u, '')
          .replace(/(?:不要|别|勿|莫)(?:(?!不要|不想|不用|拒绝|别|勿|莫).)*?(?:自己|队友)/gu, '')
          .trim()
      )
      .filter(Boolean)
      .map((clause) => ({
        text: clause,
        negative: /不想|不要|不用|无需|别|勿|莫|没有|不靠|不是|并非|非(?!常)|拒绝|不愿|不能|不必/u.test(
          clause
        )
      }))
  )
}
function score(clauses, roots, weight) {
  const terms = roots.split('|')
  return clauses.reduce(
    (total, c) => total + terms.filter((term) => c.text.includes(term)).length * (c.negative ? -8 : weight),
    0
  )
}
function strongest(candidates, rank) {
  let best = candidates[0],
    highest = -Infinity
  for (const candidate of candidates) {
    const value = rank(candidate)
    if (value > highest) {
      best = candidate
      highest = value
    }
  }
  return best
}
function schoolFor(clauses) {
  return strongest(shapes, (school) => {
    const [strong, weak, motion] = schools[school]
    return (
      score(clauses, strong, 5) +
      score(clauses, weak, 1) +
      clauses.reduce((n, c) => n + (motion.test(c.text) ? (c.negative ? -8 : 4) : 0), 0)
    )
  })
}
const imagery = [
  '孤烟',
  '冰莲',
  '青瓷',
  '秋水',
  '枫糖',
  '松饼',
  '寒梅',
  '桂花',
  '海棠',
  '锦鲤',
  '清泉',
  '流萤',
  '纸鸢',
  '琥珀',
  '春雨',
  '星河',
  '残影',
  '雷影',
  '雷火',
  '紫雷',
  '青霜',
  '风荷',
  '芦花',
  '朱砂',
  '落英',
  '黑潮',
  '赤金',
  '雷霆',
  '黑洞',
  '陨火',
  '绯红'
]
const stopwords =
  /(?:我想要?|每次|当我|希望|能够|可以|一个|一种|一下|所有|敌人|敌方|群敌|击中|周围|附近|连续|沿着|刀身|迸出|挥出|原地|留下|依次|贯穿|触碰|然后|让|的|在|时|将|把|向|与|和|成|了|用|有|被|着|得|并|及|就|再|很|也|然后|释放|触发|造成|凝成|冻结|四周|刀影)/gu
const words = new Intl.Segmenter('zh', { granularity: 'word' })
function imageWords(text) {
  return [...words.segment(text.replace(stopwords, ' '))]
    .map((word) => word.segment)
    .filter((word) => /^\p{Script=Han}+$/u.test(word))
}
function imageOf(text, hash) {
  const core = /月.*桂/u.test(text) ? '月桂' : imagery.find((image) => text.includes(image))
  // Compound images keep the opening of the first noun and the ending of the last noun.
  const companions = text.split(/搭配|配(?:上|以)?|佐以|伴以|点缀|与|以及|和/u)
  if (companions.length > 1) {
    const first = imageWords(companions[0])[0]
    const last = imageWords(companions.at(-1)).at(-1)
    if (first && last) return [...first][0] + [...last].at(-1)
  }
  if (core) {
    const tail = text.startsWith(core) ? text.slice(core.length) : ''
    // A compound object can introduce its second noun without a conjunction, as in 青瓷酒盏.
    if (/^\p{Script=Han}{1,3}(?:盏|盅|杯|糕|饼|羹|舟|灯)$/u.test(tail)) return [...core][0] + [...tail].at(-1)
    return core
  }
  const parts = imageWords(text)
  // Prefer a full noun. For unfamiliar compounds preserve the opening two characters of the image.
  const nouns = parts.filter((x) => x.length >= 2)
  const visualRoots = /[烟花莲桂糖舟松柏竹鹤青岚潮霜火雨雷墨潭溪江梅雪光鹭藤石瓷灯星月鹿铃泉叶蹄]/u
  const candidate = nouns.find((x) => visualRoots.test(x)) || nouns[0] || parts.join('')
  if (candidate.length >= 2) return [...candidate].slice(0, 2).join('')
  const seeds = ['云', '月', '竹', '雨', '雁', '梅', '砚', '江', '岚', '星', '川', '岑']
  return (candidate || seeds[(hash >>> 8) % seeds.length]) + seeds[hash % seeds.length]
}
export function localSoul(text = '') {
  text = String(text).trim().slice(0, 160)
  const clauses = intentClauses(text)
  const phrases = clauses.filter((c) => !c.negative).map((c) => c.text)
  const affirmed = phrases.join('，')
  const shape = schoolFor(clauses)
  const hash = intentHash(text)
  const image = imageOf(affirmed, hash)
  const trigger = strongest(Object.keys(triggerRoots), (kind) => score(clauses, triggerRoots[kind], 5))
  const [, baseHue, radius, knockback, pull] = styles[shape]
  const hue = /绯|红|血/.test(affirmed)
    ? 347
    : /蓝|苍/.test(affirmed)
      ? 201
      : /金|阳/.test(affirmed)
        ? 38
        : baseHue
  const endings = schools[shape][3]
  const ending = endings[((hash ^ (hash >>> 13)) >>> 0) % endings.length]
  const phrase = (phrases.find((x) => x.includes(image)) || phrases[0] || '').slice(0, 22)
  const dedication =
    phrase && phrase !== image ? '念起「' + phrase + '」，取' + image + '入刃。' : '「' + image + '」入刃。'
  const verses = {
    wave_triple: '腕间留一分余香，刃上便多一重回浪。',
    vortex_pull: '收腕处百川倒转，刀心自有深渊。',
    phantom_clone: '身已过桥，衣上旧影才从雪里起身。',
    thunder_chain: '刀背初鸣，远处的铁衣已听见回声。',
    frost_nova: '清光出鞘，寒意沿四野一瓣一瓣地开。',
    meteor_cleave: '将肩头的分量交给大地，群山只应一声。'
  }
  return {
    name: image + '·' + ending,
    image,
    inscription: dedication + verses[shape],
    shape,
    school: shape === 'thunder_chain' ? 'chain_lightning' : shape,
    trigger,
    hue,
    secondaryHue: (hue + (hash & 1 ? 1 : -1) * (9 + ((hash >>> 1) % 24)) + 360) % 360,
    radius,
    knockback,
    pull,
    intent: text,
    source: 'local',
    provider: 'zhanyuan-semantic-engine'
  }
}
function prose(value, limit) {
  const text = short(value, '', limit)
  const plain = text.replace(/[\p{P}\p{S}\p{Z}\p{C}]/gu, '')
  if (
    /^(?:无|暂无|略|空|无内容|暂无内容|无有效内容|待定|没有|不适用|占位符|undefined|null|none|na|tbd|ok)$/iu.test(
      plain
    )
  )
    return ''
  const han = text.match(/\p{Script=Han}/gu)?.length || 0
  if (han < 2 && !/\p{L}{2,}\s+\p{L}{2,}/u.test(text)) return ''
  return text
}
function soulName(value) {
  return typeof value === 'string' && /^[\u3400-\u9fff]{2,8}(?:·[\u3400-\u9fff]{2,6})?$/u.test(value)
    ? prose(value, 15)
    : ''
}
export function validateSoul(raw, fallback) {
  const shape = raw?.shape === 'chain_lightning' ? 'thunder_chain' : raw?.shape
  if (!shapes.includes(shape) || !triggers.includes(raw.trigger)) return fallback
  const name = soulName(raw.name),
    inscription = prose(raw.inscription, 90)
  if (!name && !inscription) return fallback
  const defaults = styles[shape]
  return {
    ...fallback,
    name: name || fallback.name,
    inscription: inscription || fallback.inscription,
    shape,
    school: shape === 'thunder_chain' ? 'chain_lightning' : shape,
    trigger: raw.trigger,
    hue: finite(raw.hue, defaults[1], 0, 359),
    secondaryHue: finite(raw.secondaryHue, fallback.secondaryHue, 0, 359),
    radius: finite(raw.radius, defaults[2], 2.8, 8),
    knockback: finite(raw.knockback, defaults[3], 0, 3),
    pull: finite(raw.pull, defaults[4], 0, 4)
  }
}
function flawOf(s) {
  if (s.dodgeCount >= Math.max(3, s.parryAttemptCount * 2)) return 'roll'
  if (s.parrySuccessCount >= 3 && s.parrySuccessCount >= 0.58 * s.parryAttemptCount && !s.greedyHitTaken)
    return 'parry'
  if (s.greedyHitTaken > 0 || s.lightAttackCount >= Math.max(5, s.heavyAttackCount * 3)) return 'greed'
  if (s.parrySuccessCount >= 2) return 'parry'
  return 'distance'
}
export function bridgeTelemetry(value) {
  if (!value || typeof value !== 'object') return null
  return {
    firstBreak: oneOf(value.firstBreak, ['elder', 'swift'], ''),
    hitsTaken: Math.round(finite(value.hitsTaken, 0, 0, 10000)),
    covers: Math.round(finite(value.covers, 0, 0, 1000))
  }
}
export function localJudge(input = {}) {
  const stage = Math.round(finite(input.stage, 1, 1, 3))
  const bridge = stage === 2 ? bridgeTelemetry(input.brothers) : null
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
    roll: '雪上尽是你的脚印，刀口却还是凉的。桥上你能退，山下有人躲在你身后，那时候又往哪里退？',
    greed: s.greedyHitTaken
      ? '方才那一刀明明已经得手，你却又递了半寸。为师教你留的那口气，原是叫你活着把刀收回来。'
      : '轻刀走得漂亮。可那铜甲只响不裂，你还追着响声走。沉肩，等它自己把分量送到刃上。',
    parry: '听见了？刀未相接，风先换了声。方才你敢在那一瞬立住脚，为师当年也是这么学会接第一记重刃的。',
    distance:
      s.hpRemainingPct < 55
        ? '袖口洇了血，手还攥得这样紧。把肩放下来。疼的时候也能看清来招，这柄刀才真是你的。'
        : s.backstabRatio > 0.35
          ? '你绕到它背后时，踩的都是旧雪。好眼力。只是山下的仇家会回头，记住回身那只肩。'
          : '你看它肩膀一沉才出刀，这便对了。往后刀锋到了眼前，也别忘了先看执刀的人。'
  }
  const memory = [
    ...(Array.isArray(old.memory) ? old.memory.filter((v) => typeof v === 'string').slice(-2) : []),
    ['古道', '断桥', '殿前'][stage - 1] +
      '见你' +
      { roll: '步快而刀迟', greed: '得手后仍追刀', parry: '听刃敢迎锋', distance: '量好步子再进身' }[flaw] +
      '。'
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
    provider: 'zhanyuan-semantic-engine',
    brothers: bridge
      ? (() => {
          const t = bridge
          const first =
            t.firstBreak === 'elder'
              ? '能把我这柄阔刀掀开，凭的是脚跟。'
              : t.firstBreak === 'swift'
                ? '惊鸿撤腕那一下，你架得稳。'
                : '桥窄风横，你总算站住了。'
          const guard =
            s.parrySuccessCount >= 3
              ? '接重刃时你肯沉肩了。往后遇上硬手，记得把身后的人护严实。'
              : t.hitsTaken > 2
                ? '左肋那处还疼吧？把肘收回去。师兄在桥上替你挡得，山下可够不着了。'
                : '接刀时把后脚再钉牢些。下山给师兄带壶酒，瓶子要整的。'
          const pace = s.greedyHitTaken
            ? '看，你又舍不得收最后那一刀。我退半步是诱你追，山下可没人替你喊停。'
            : s.lightAttackCount > Math.max(4, s.heavyAttackCount * 3)
              ? '快归快，别让腕子追在刀后头。你若肯慢半拍，我倒未必躲得开。'
              : s.clearTimeSec < 40
                ? '你在我的快刀里偷出一拍空当。行啊，这一手我可没教你。'
                : '知道等我刀走老了才还手，小师弟如今也肯动脑子了。'
          return {
            elder: first + guard,
            swift: pace + (t.covers ? '记着替你挡刀的人。' : '到山下，替我也看一眼春天。')
          }
        })()
      : null,
    dialogue:
      stage === 1
        ? observations[flaw]
        : stage === 2
          ? `上回我记着你${{ roll: '只顾闪身', greed: '贪那一刀', parry: '喜迎正锋', distance: '惜身远走' }[oldFlaw]}。${improved ? '这一阵总算学进去了。' : '那处破绽，师父亲自来讨。'}${observations[flaw]}`
          : '刀尖离我喉头还剩三分，你的手便定住了。好，这一招学成了。',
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
    analysis: {
      照胆鸣金:
        '古道铜甲上的刀痕，师父看见了。方才刀锋到了我喉前，你的腕子稳稳收住，一丝也没抖。这柄刀，交给你了。',
      断岳开天: '那一记重刀落下时，为师脚下的殿砖都在颤。可你肯把最末一分力收回。山门之外，记得这分轻重。',
      踏影渡渊: '山门前的雪留不住你的脚印。如今身后是满城灯火，去吧，把那条别人走不通的路踏出来。',
      绯刃惊鸿: '你在石桥学会看锋，在殿阶学会收势。旧刀在为师手里守了半生，往后的事，让它跟着你去看。'
    }[title]
  }
}
function spoken(value, fallback, limit) {
  const text = prose(value, limit)
  return text && !/[0-9０-９]|百分之|弹反数|耗时|剩余血量/.test(text) ? text : fallback
}
export function validateJudge(raw, fallback) {
  if (!raw || typeof raw !== 'object') return fallback
  const dialogue = spoken(raw.dialogue, '', 190),
    analysis = spoken(raw.analysis, '', 180)
  const elder = fallback.brothers && spoken(raw.brothers?.elder, '', 118)
  const swift = fallback.brothers && spoken(raw.brothers?.swift, '', 118)
  if (!dialogue && !analysis && !elder && !swift) return fallback
  const f = fallback,
    m = raw.mind || {},
    l = raw.law || {},
    b = raw.boss || {}
  const bool = (x, d) => (typeof x === 'boolean' ? x : d)
  return {
    ...f,
    brothers: f.brothers
      ? {
          elder: elder || f.brothers.elder,
          swift: swift || f.brothers.swift
        }
      : null,
    dialogue: dialogue || f.dialogue,
    mind: {
      ...f.mind,
      concern: Math.round(finite(m.concern, f.mind.concern, 0, 100)),
      approval: Math.round(finite(m.approval, f.mind.approval, 0, 100)),
      memory: [...f.mind.memory.slice(0, -1), prose(m.summary, 100) || f.mind.memory.at(-1)]
    },
    law: {
      arenaShrinkLightning: bool(l.arenaShrinkLightning, f.law.arenaShrinkLightning),
      thornsCounterAura: bool(l.thornsCounterAura, f.law.thornsCounterAura),
      primaryEnemy: oneOf(l.primaryEnemy, ['shield_guard', 'storm_brute'], f.law.primaryEnemy)
    },
    boss: {
      feintParryRate: finite(b.feintParryRate, f.boss.feintParryRate, 0.05, 0.7),
      dashInterceptSide: oneOf(b.dashInterceptSide, ['left', 'right', 'center'], f.boss.dashInterceptSide),
      aggressionTempo: finite(b.aggressionTempo, f.boss.aggressionTempo, 0.8, 1.6)
    },
    title: four(raw.title, f.title),
    analysis: analysis || f.analysis
  }
}
