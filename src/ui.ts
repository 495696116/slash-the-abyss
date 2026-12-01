import { catalog, loadImageSafe, setTitleGate, type AssetMap } from './library'
import { dialogue } from './beats'
import { TitleScreen } from './title-screen'
import { fullstack } from './deployment'
import { sentinelName, type Actor, type Input, type Soul, type World } from './types'
import { cameraPresets } from './view'
import { validateSoul } from '../shared/rules.mjs'
export const names = ['', '试锋', '破执', '断羁']
const weather = ['', '山腰残碑古道', '断刃牌坊石桥', '山巅镇渊殿前']
const numbers = ['', '壹', '贰', '叁']
const foes: Record<string, string> = {
  elder: '大师兄 · 沈重山',
  swift: '二师兄 · 陆惊鸿',
  sentinel: '镇关铜傀',
  claw: '试刃魔傀 · 狂爪',
  caster: '试刃魔傀 · 冥火',
  shield_guard: '紫电重盾卫',
  storm_brute: '雷暴霸体狂魔',
  master: '守关宗师'
}
const forms: Record<string, string> = {
  wave_triple: '三叠刀气',
  vortex_pull: '玄涡聚敌',
  phantom_clone: '雷影残身',
  thunder_chain: '连锁雷霆',
  frost_nova: '霜阵禁足',
  meteor_cleave: '陨火重劈'
}
const triggerNames: Record<string, string> = {
  active_skill: '主动施放',
  on_dodge: '闪避时觉醒',
  on_parry: '弹反时觉醒',
  combo_finisher: '三连终式觉醒'
}
const presets = [
  { name: '绯红三叠破空浪', intent: '三道绯红次元剑气波', cue: '向前斩出绯红三叠浪' },
  { name: '踏影留雷分身斩', intent: '闪避原地留雷电爆炸残影', cue: '闪避后留下雷影' },
  { name: '幽冥黑洞聚群魔', intent: '把周围怪物吸过来的黑洞重劈', cue: '向刀心牵引群敌' },
  { name: '九天玄冰锁敌喉', intent: '冰封四周群敌的极寒冰棱剑阵', cue: '霜阵禁足' },
  { name: '大漠天星碎重盾', intent: '从天而降砸碎护盾的陨火巨剑', cue: '落刃震退重盾' }
]
const watchCounters = ['parrySuccessCount', 'dodgeLeft', 'dodgeRight', 'backHits', 'greedyHitTaken'] as const
type WatchStats = Pick<World['stats'], typeof watchCounters[number]>
const whisperDuration = 2600
const whisperInterval = 4200
const executeCue = '破势 · 左键断金'
const brotherKinds = ['elder', 'swift'] as const
const counterReports: Record<string, { notice: string; note: string }> = {
  '剑反　·　破法': { notice: '剑反破法', note: '见你借来剑破法，已记下还锋时机' },
  '截脉　·　破招': { notice: '截脉破招', note: '见你截脉断招，已记下出刀先后' }
}

function observedMove(previous: WatchStats, stats: WatchStats) {
  if (stats.parrySuccessCount > previous.parrySuccessCount) return '听刃辨势，已记下你架刀火候'
  const { dodgeLeft, dodgeRight } = stats
  if (dodgeLeft > previous.dodgeLeft && dodgeLeft >= 2 && dodgeLeft > dodgeRight) return '察你惯向左侧踏隙，殿前将截你左路'
  if (dodgeRight > previous.dodgeRight && dodgeRight >= 2 && dodgeRight > dodgeLeft) return '察你惯向右侧踏隙，殿前将截你右路'
  if (stats.backHits > previous.backHits) return '身法绕后取隙，暗记你滑步刀路'
  if (stats.greedyHitTaken > previous.greedyHitTaken) return '见你贪刀忘守，护犊执念微增'
  return ''
}
const notices: Record<string, string> = {
  '正面封锁　·　弹反或绕背': '正面有盾，可弹反或绕背',
  '师父横刀　·　收势再攻': '师父已架刀',
  '架势已破　·　轻击一闪': '架势已破',
  '踏隙　·　极限闪避': '闪避成功',
  '完美弹反　·　轻击处决': '弹反成功',
  '回身　·　追风斩': '', '一闪　·　断金': '一闪断金', '八卦镇魂刀阵': '',
  '饮露回元': '已饮灵丹', '破势剑波　·　踏隙越锋': '剑气将至，可闪避',
  '灵丹入囊　·　饮药 +1': '灵丹 +1', '赤金魂玉　·　刀势增强': '魂玉 +1',
  '封印再动　·　第二阵': '前方还有守卫', '余烬醒转　·　终阵': '前方还有守卫'
}
const icons: Record<string, string> = {
  sound: '<path d="M3 9h4l5-4v14l-5-4H3z M15 8c3 2 3 6 0 8m3-11c5 4 5 10 0 14"/>',
  mute: '<path d="M3 9h4l5-4v14l-5-4H3z M16 9l5 6m0-6-5 6"/>',
  help: '<path d="M6 3h13a2 2 0 0 1 0 4h-1v11m-12-15a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12a2 2 0 0 0 0-4H7a2 2 0 0 0-2 2m3-10h6m-6 4h5"/>',
  blade: '<path d="m4 20 5-5m-3-3 6 6m-4-4L20 2l-2 7-7 7"/>',
  guard: '<path d="m12 3 8 3v6c0 5-5 8-8 10-3-2-8-5-8-10V6z M12 6v12"/>',
  wave: '<path d="m3 18 6-6-2-1 8-7m-7 16 7-7-2-1 7-7"/>',
  arrow: '<path d="M3 12h17m-6-6 6 6-6 6"/>',
  seal: '<path d="m12 2 8 6-8 14L4 8z M5 8h14M12 4v15m0-10 5-4"/>',
  close: '<path d="m5 5 14 14M19 5 5 19"/>'
}
const icon = (id: string) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${icons[id] || ''}</svg>`
const esc = (s: unknown) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]!
  )
const key = (s: string) => `<kbd>${s}</kbd>`
const healthTrack = (kind: 'health' | 'enemy', hp: string, loss: string) =>
  `<div class="bar ${kind}"><i class="damage-trail" id="${loss}"></i><i class="blood" id="${hp}"></i></div>`
const executeSeal = (id: string) => `<span class="execute-seal" id="${id}" aria-hidden="true" hidden>${executeCue}</span>`
function spoken(line: string | undefined, fallback: string) {
  if (!line || /断山河|活不过三息|休伤你二师兄/u.test(line)) return esc(fallback)
  return esc(line.replace(/[！!]+/gu, '。').replace(/—{2,}/gu, '，'))
}
function shortInscription(name: string) {
  const letters = [...name].filter((c) => /[\p{L}\p{N}]/u.test(c))
  return letters.length <= 4 ? letters.join('') : [...letters.slice(0, 2), ...letters.slice(-2)].join('')
}
const safeHue = (hue: number) => Number.isFinite(hue) ? hue : 42
const measure = (value: number) => Number.isFinite(value) ? value.toFixed(1) : '—'
function modelBadge(model?: string) {
  const clean = typeof model === 'string' ? model.trim().replace(/^(?:Qwen|deepseek-ai|ZhipuAI)\//i, '') : ''
  return clean && clean !== 'unknown' ? clean : 'Qwen3-32B'
}
function soulMint(soul: Soul, slot: string) {
  const primary = safeHue(soul.hue), secondary = safeHue(soul.secondaryHue)
  const source = soul.provider === 'modelscope-qwen'
    ? `${modelBadge((soul as Soul & { model?: string }).model)} 实时编译`
    : '本地语义引擎编译'
  const colors = `主魂色 ${primary}°，副魂色 ${secondary}°`
  return `<section class="soul-mint" aria-label="AI 刀魂编译参数谱" style="--soul-hue:${primary};--soul-secondary:${secondary}">
    <header><kbd>${slot}</kbd><b>${esc(soul.name)}</b><div class="mint-stamp"><span>AI 刀魂编译谱</span><small class="mint-source">${source}</small></div></header>
    ${soul.inscription ? `<p class="inscription">${esc(soul.inscription)}</p>` : ''}
    <dl class="soul-spectrum">
      <div><dt>魂色</dt><dd class="soul-colors" role="img" aria-label="${colors}" title="${colors}"><i></i><i></i></dd></div>
      <div><dt>构型</dt><dd>${esc(forms[soul.shape] ?? '未载')}</dd></div>
      <div><dt>觉醒</dt><dd>${esc(triggerNames[soul.trigger] ?? '未载')}</dd></div>
      <div><dt>杀伤范围</dt><dd>${measure(soul.radius)}m</dd></div>
      <div><dt>聚敌牵引</dt><dd>${measure(soul.pull)}</dd></div>
      <div><dt>震退破势</dt><dd>${measure(soul.knockback)}</dd></div>
    </dl></section>`
}
function npcRecord(s: World) {
  const { mind, law, boss } = s.ai
  const memories = mind.memory.slice(-2)
  const memory = memories
    .map((line: string) => {
      const excerpt = line.replace(/^(古道|断桥|殿前)见你/u, '$1 · ').replace(/[。！？]$/u, '')
      return `<span title="${esc(line)}">${esc(excerpt)}</span>`
    })
    .join('')
  const windupChange = Math.round((1 / boss.aggressionTempo - 1) * 100)
  const windup =
    windupChange === 0 ? '起手如常' : `起手${windupChange < 0 ? '缩短' : '延长'} ${Math.abs(windupChange)}%`
  const tactics =
    s.stage === 1
      ? [law.arenaShrinkLightning ? '断桥雾障收紧' : '断桥留宽道', law.thornsCounterAura ? '三刀反震' : '']
      : [
          '师父' + windup,
          { left: '截你左路', right: '截你右路', center: '正面截击' }[
            boss.dashInterceptSide as 'left' | 'right' | 'center'
          ]
        ]
  return `<dl class="npc-record" aria-label="AI NPC 观招记录">
    <div><dt>记忆留痕 <small lang="en">AI NPC</small></dt><dd class="npc-memory">${memory}</dd></div>
    <div><dt>心境量化</dt><dd class="npc-mind"><span>护犊执念 <b>${esc(mind.concern)}</b></span><span>出关认可 <b>${esc(mind.approval)}</b></span></dd></div>
    <div><dt>规则校验生效</dt><dd class="npc-tactics">${tactics
      .filter(Boolean)
      .map((line) => `<span>${esc(line)}</span>`)
      .join('')}</dd></div>
  </dl>`
}
export type OracleAudit = {
  source: string; model: string; latencyMs: number; ruleClamped: boolean
  waitMs?: number; localMs?: number; attemptedModel?: string
}
type JudgeInput = { stats: World['stats']; mind: World['ai']['mind'] }
const auditChannels: Record<string, string> = {
  modelscope: 'ModelScope API-Inference',
  dashscope: 'DashScope',
  openai: 'OpenAI 兼容接口',
  sglang: 'SGLang 本地推理',
  local: '本地确定性语义引擎兜底'
}
function auditChannel(reply?: { source: string } | null) {
  const audit = (reply as { _audit?: OracleAudit } | null | undefined)?._audit
  if (!audit) return '推演待录'
  const fmt = (ms: number) => (ms < 1 ? '<1\u00a0ms' : Math.round(ms) + '\u00a0ms')
  if (audit.source === 'local') {
    if (audit.waitMs !== undefined && audit.waitMs >= 20) {
      const upstream = audit.attemptedModel ? `上游 ${audit.attemptedModel} ` : '上游'
      return `${auditChannels.local} · 总计 ${fmt(audit.latencyMs)}（${upstream}等待 ${fmt(audit.waitMs)} · 本地计算 ${fmt(audit.localMs ?? 0)}）`
    }
    return auditChannels.local + ' · ' + fmt(audit.latencyMs)
  }
  return [auditChannels[audit.source] || '模型接口', audit.model, fmt(audit.latencyMs),
    audit.ruleClamped ? '规则层已修正' : '规则层已校验'].join(' · ')
}
function auditDrawer(s: World, input: JudgeInput | undefined, open: boolean) {
  const verdict = s.lastVerdict, soul = s.pendingSoul
  const { stats, mind } = input || {}
  const telemetry = stats && mind
    ? `左闪 ${stats.dodgeLeft} / 右闪 ${stats.dodgeRight} · 弹反成功 ${stats.parrySuccessCount} · 贪刀受击 ${stats.greedyHitTaken}`
    : '遥测待录'
  const { law, boss } = s.ai
  const checked = soul && validateSoul(soul, soul)
  const inBounds = soul && checked !== soul && checked &&
    (['shape', 'trigger', 'hue', 'secondaryHue', 'radius', 'pull', 'knockback'] as const)
      .every(key => checked[key] === soul[key])
  const onlineModel = ([verdict, s.ai, soul, ...s.souls] as ({ provider?: string; model?: string } | null | undefined)[])
    .find(x => x?.provider === 'modelscope-qwen')?.model
  const online = verdict?.provider === 'modelscope-qwen' || s.ai.provider === 'modelscope-qwen' ||
    soul?.provider === 'modelscope-qwen' || s.souls.some(item => item.provider === 'modelscope-qwen')
  const guardLabel = foes[law.primaryEnemy] ? `${foes[law.primaryEnemy]} (${law.primaryEnemy})` : law.primaryEnemy
  return `<details class="ai-audit-drawer"${open ? ' open' : ''}>
    <summary><span class="audit-head-main"><i class="audit-dot" aria-hidden="true">●</i><strong>查验本劫 AI 推演原卷</strong><small>回包 · 遥测 · 规则校验</small></span><span class="audit-model-tag">${online ? `ModelScope · ${esc(modelBadge(onlineModel))} 在线真推演` : '确定性语义引擎护航'}</span></summary>
    <dl class="audit-grid">
      <div><dt>推理通道</dt><dd>评刀 · ${esc(auditChannel(verdict))}</dd><dd>铸魂 · ${esc(auditChannel(soul))}</dd></div>
      <div><dt>本劫输入遥测</dt><dd>${esc(telemetry)}</dd>${mind ? `<dd>入卷心境 · 执念 ${esc(mind.concern)} / 认可 ${esc(mind.approval)}</dd>` : ''}</div>
      <div><dt>规则层落盘裁决</dt>${verdict ? `<dd>雾障收紧 ${law.arenaShrinkLightning ? '启' : '止'} · 反震 ${law.thornsCounterAura ? '启' : '止'}</dd>
      <dd>${esc(guardLabel)} · 截击 ${esc(boss.dashInterceptSide)}</dd>` : '<dd>裁决待录</dd>'}
      <dd>${soul ? (inBounds ? '刀魂六维边界校验通过' : '刀魂六维边界校验异常') : '刀魂待铸'}</dd></div>
    </dl></details>`
}
const defaultAlias = '关门弟子'
const boardKey = 'zy-hall-of-passes-v1'
type PassEntry = { alias: string; clearSec: number; parries: number; approval: number; title: string; souls: string[] }
type RankedPass = PassEntry & { benchmark?: boolean }
const localBenchmarks: RankedPass[] = [
  { alias: '初代守关人', clearSec: 148, parries: 6, approval: 94, title: '听刃宗师', souls: [], benchmark: true },
  { alias: '沈重山', clearSec: 172.4, parries: 4, approval: 88, title: '镇桥真传', souls: [], benchmark: true },
  { alias: '陆惊鸿', clearSec: 196.8, parries: 3, approval: 83, title: '惊鸿刀客', souls: [], benchmark: true }
]
const rankPasses = (a: PassEntry, b: PassEntry) => a.clearSec - b.clearSec || b.approval - a.approval
const passTime = (seconds: number) => seconds.toFixed(2).replace(/0$/, '') + ' s'
function passRecord(s: World): Omit<PassEntry, 'alias'> | undefined {
  if (s.freeTrial || !s.lastVerdict || ![0, 1, 2].every(i => s.history[i]?.clearTimeSec > 0)) return
  const sum = (field: keyof World['stats']) => s.history.slice(0, 3).reduce((n, h) => n + (h[field] || 0), 0)
  const totalClearSec = Math.round(sum('clearTimeSec') * 100) / 100
  const totalParries = sum('parrySuccessCount'), totalDodges = sum('dodgeCount'), totalGreedy = sum('greedyHitTaken')
  const title = totalParries >= 5 ? '听刃无双 · 破法宗师'
    : totalGreedy === 0 && totalDodges >= 6 ? '踏雾惊鸿 · 绝影刀客'
    : totalClearSec < 135 ? '疾电破关 · 斩渊剑首' : '破执问心 · 出关真传'
  const souls = s.souls.slice(0, 2).flatMap(({ name }) => {
    const glyphs = [...name].filter(c => /\p{Script=Han}/u.test(c))
    if ([4, 6].includes(glyphs.length) && /^\p{Script=Han}+(?:·\p{Script=Han}+)?$/u.test(name)) return [name]
    return glyphs.length >= 4 ? [glyphs.slice(0, glyphs.length >= 6 ? 6 : 4).join('')] : []
  })
  return {
    clearSec: totalClearSec, parries: totalParries, approval: s.ai.mind.approval, title, souls
  }
}
function boardEntries(value: unknown): RankedPass[] {
  if (!Array.isArray(value)) throw new Error('Invalid pass board')
  return value.filter((row): row is RankedPass =>
    typeof row?.alias === 'string' && typeof row.title === 'string' && Number.isFinite(row.clearSec) &&
    Number.isFinite(row.approval)
  )
}
function localBoard(entry?: PassEntry) {
  let saved: RankedPass[] = []
  try { saved = boardEntries(JSON.parse(localStorage.getItem(boardKey) || '[]')) } catch {}
  if (entry) {
    saved = [...saved, entry].sort(rankPasses).slice(0, 20)
    try { localStorage.setItem(boardKey, JSON.stringify(saved)) } catch {
      return { entries: [...saved, ...localBenchmarks].sort(rankPasses), mode: '本次石碑' }
    }
  }
  return { entries: [...saved, ...localBenchmarks].sort(rankPasses), mode: '本地石碑' }
}
async function loadBoard(entry?: PassEntry) {
  if (!fullstack) return localBoard(entry)
  try {
    const response = await fetch('/api/leaderboard', {
      ...(entry && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(entry) }),
      signal: AbortSignal.timeout(3500)
    })
    if (!response.ok) throw new Error('Pass board unavailable')
    return { entries: boardEntries((await response.json()).entries), mode: '山门共榜' }
  } catch {
    return localBoard(entry)
  }
}
function renderBoard(section: HTMLElement, board: Awaited<ReturnType<typeof loadBoard>>) {
  const rows = board.entries.slice(0, 5).map(row => {
    const li = document.createElement('li')
    const alias = document.createElement('span')
    const title = document.createElement('span')
    const time = document.createElement('b')
    alias.textContent = row.alias
    title.textContent = row.title.split(' · ').at(-1)!
    time.textContent = passTime(row.clearSec)
    if (row.benchmark) li.className = 'benchmark'
    li.append(alias, ' ', title, ' ', time)
    return li
  })
  section.querySelector('ol')!.replaceChildren(...rows)
  section.querySelector('.board-mode')!.textContent = board.mode
}
const format = (sec: number) =>
  Math.floor(sec / 60)
    .toString()
    .padStart(2, '0') +
  '′ ' +
  Math.floor(sec % 60)
    .toString()
    .padStart(2, '0') +
  '″'
const controls = [
  ['W A S D', '移动'],
  ['左键 / J', '连斩三次，弹反后轻击处决'],
  ['长按左键 / U', '重劈，鼠标蓄力 0.26 秒'],
  ['右键 / K', '架刀，起手 0.24 秒可弹反'],
  ['空格 / Shift', '闪避，收身后轻击可追斩'],
  ['中键 / Tab', '锁敌或解锁 · 滚轮切换对手'],
  ['Q / F', '第一、第二铭刻刀魂'],
  ['V', '布刀阵，消耗八成魂力'],
  ['E / R', '饮用灵丹，回复 45 点气血'],
  ['M / Esc', '静音 / 暂停与键位']
]
export interface Hooks {
  start(): void
  listen(): void
  command(c: Input['command']): void
  forge(s: string): void
  mute(): void
  muted(): boolean
  replay(): void
  camera(id: string): void
  hold(action: string, down: boolean): void
}
export class UI {
  private title: TitleScreen
  private panel = document.createElement('div')
  private hud = document.createElement('div')
  private phaseBanner = document.createElement('div')
  private tools = document.createElement('div')
  private watcher: HTMLElement
  private watcherRecords: HTMLElement
  private watcherLabel: HTMLElement
  private whisper: HTMLElement
  private seenAudits = new Set<object>()
  private lastOracleMs = 0
  private lastRecordsHtml = ''
  private auditStage = 0
  private previousWatch: WatchStats | null = null
  private previousReport = ''
  private previousReportTime = 0
  private lastWhisperAt = -Infinity
  private probe = document.createElement('pre')
  private dialog = document.createElement('dialog')
  private progress = 0
  private filmPlaying = false
  private cinematic = false
  private art: AssetMap = {}
  private artReady = false
  private loadError = ''
  private lastPickup = -1
  private signature = ''
  private displayedVerdict: World['lastVerdict'] = null
  private displayedSoul?: Soul
  private controlOn = false
  private active: World | null = null
  private crafting = false
  private previousIntent = ''
  private judgeInput?: { world: World; stage: World['stage']; input: JudgeInput }
  debug = false
  review = false
  private lastHud = ''
  private healthReadings = new Map<string, { actor: string; fraction: number }>()
  constructor(private hooks: Hooks) {
    const layer = document.getElementById('interface')!
    this.title = new TitleScreen(hooks.listen)
    setTitleGate(this.title.ready)
    const iconsReady = catalog.then((lib) => {
      this.art = lib.ui
      const icons = Object.entries(this.art).filter(([id]) => id.startsWith('icon_'))
      return Promise.all(icons.map(([, url]) => loadImageSafe(url).catch(() => {})))
    })
    void Promise.all([this.title.ready, iconsReady])
      .then(() => {
        this.artReady = true
        this.title.loadingState(this.progress, this.canStart, this.loadError)
      })
      .catch(() => {
        // Even if cover art fails after 3 retries, keep menu usable instead of bricking entry
        this.artReady = true
        this.title.loadingState(this.progress, this.canStart, this.loadError)
      })
    this.tools.className = 'tools'
    this.panel.className = 'story'
    this.hud.className = 'hud'
    this.probe.className = 'probe'
    this.probe.hidden = true
    this.phaseBanner.className = 'phase-challenge'
    this.phaseBanner.id = 'awakening-banner'
    this.phaseBanner.setAttribute('aria-hidden', 'true')
    this.phaseBanner.hidden = true
    this.tools.hidden = true
    layer.append(this.tools, this.hud, this.panel, this.phaseBanner, this.probe, this.dialog)
    this.tools.innerHTML = `<div class="watcher" hidden><div class="watcher-records" aria-label="实时观招与推演记录"></div><span class="ai-status" role="status" title="记录闪避方位、弹反、绕背与贪刀，由魔搭 Qwen 大模型跨劫推演心境与变阵。"><i aria-hidden="true">●</i> <span class="watcher-label"></span></span>
      <aside class="watcher-whisper" role="status" hidden><small>宗师观招 · </small><span></span></aside></div>
      <button data-act="mute" class="icon-btn"></button><button data-act="help" class="icon-btn" aria-label="招式谱与暂停" title="招式谱与暂停 (Esc)">${icon('help')}</button>`
    this.watcher = this.tools.querySelector('.watcher')!
    this.watcherRecords = this.watcher.querySelector('.watcher-records')!
    this.watcherLabel = this.watcher.querySelector('.watcher-label')!
    this.whisper = this.watcher.querySelector('.watcher-whisper')!
    this.soundIcon()
    this.dialog.className = 'mountain-scroll'
    this.dialog.setAttribute('aria-labelledby', 'book-title')
    this.dialog.addEventListener('cancel', (e) => {
      e.preventDefault()
      this.closeBook()
    })
    this.dialog.addEventListener('click', (e) => {
      if (e.target === this.dialog) this.closeBook()
    })
    layer.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLButtonElement>('button[data-act]')
      if (!b || b.disabled) return
      const act = b.dataset.act!
      if (this.active?.phase === 'title' && !this.canStart) return
      if (act === 'start') hooks.start()
      else if (act === 'mute') {
        hooks.mute()
      } else if (act === 'motion') {
        this.title.toggleMotion()
        this.bookSettings()
      } else if (act === 'close-book') this.closeBook()
      else if (act === 'codex' || act === 'settings') this.openBook(act)
      else if (act === 'help') this.help()
      else if (act === 'retry' || act === 'trial' || act === 'continue') hooks.command(act)
      else if (act === 'replay') hooks.replay()
      else if (act === 'forge' || act === 'preset') {
        const input = document.getElementById('intent') as HTMLInputElement | null
        const text = act === 'preset' ? presets[Number(b.dataset.index)]?.intent : (input?.value || '').trim()
        if (input && text) input.value = text
        if (text) {
          this.previousIntent = text
          hooks.forge(text)
        } else input?.focus()
      }
    })
    this.panel.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return
      if (e.key === 'Enter' && (e.target as HTMLElement).id === 'intent') {
        e.preventDefault()
        this.panel.querySelector<HTMLButtonElement>('[data-act=forge]')?.click()
      }
    })
    this.panel.addEventListener('submit', (e) => {
      const form = e.target as HTMLFormElement
      if (form.matches('.hall-of-passes form')) {
        e.preventDefault()
        void this.inscribePass(form)
      }
    })
    layer.addEventListener('pointerdown', (e) => {
      const el = (e.target as Element).closest<HTMLElement>('[data-hold]')
      if (!el || e.button !== 0) return
      e.preventDefault()
      el.setPointerCapture(e.pointerId)
      hooks.hold(el.dataset.hold!, true)
    })
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
      layer.addEventListener(name, (e) => {
        const el = (e.target as Element).closest<HTMLElement>('[data-hold]')
        if (el) hooks.hold(el.dataset.hold!, false)
      })
  }
  soundIcon() {
    const b = this.tools.querySelector<HTMLButtonElement>('button[data-act=mute]')!
    b.innerHTML = icon(this.hooks.muted() ? 'mute' : 'sound')
    b.setAttribute('aria-label', this.hooks.muted() ? '开启声音' : '静音')
    b.setAttribute('aria-pressed', String(this.hooks.muted()))
    b.title = this.hooks.muted() ? '开启声音 (M)' : '静音 (M)'
    this.bookSettings()
  }
  private bookSettings() {
    for (const [act, state] of [['mute', !this.hooks.muted()], ['motion', this.title.moves]] as const) {
      const button = this.dialog.querySelector<HTMLButtonElement>(`[data-act="${act}"]`)
      if (!button) continue
      button.setAttribute('aria-pressed', String(state))
      button.querySelector('b')!.textContent = act === 'motion' && this.title.systemStill ? '跟随系统静止' : state ? '开启' : '关闭'
      if (act === 'motion') button.disabled = this.title.systemStill
    }
  }
  private openBook(page: 'codex' | 'settings') {
    if (this.dialog.open || this.cinematic || (this.active?.phase === 'title' && !this.canStart)) return
    const codex = page === 'codex', home = this.active?.phase === 'title'
    const bookSwitch = (act: string, label: string) =>
      `<button type="button" class="book-switch" data-act="${act}"><span>${label}</span><b></b></button>`
    this.dialog.innerHTML = `<article class="book"><button type="button" class="book-close" data-act="close-book" aria-label="合上卷册">${icon('close')}</button>
      <h2 id="book-title">${codex ? '断刃宗卷' : '音画键位'}</h2>
      ${codex ? `<h3>跨劫心境推演 · 破邪铸刀魂</h3>
      <p>每过一劫，师父都会记下你怎样出刀、架刀和闪避。下一关的守势和他在殿前的刀路，也会随之改变。</p>
      <p>在古道与断桥收刀后，写下想练的一招。铸成的两道刀魂，分别以 Q、F 施展。</p>`
        : `<div class="book-settings">${bookSwitch('mute', '游戏声音')}${home ? bookSwitch('motion', '山门背景动态') : ''}</div>`}
      <h3>键鼠招式谱</h3><div class="moves">${controls.map(([a, b]) => `<div>${key(a)}<span>${b}</span></div>`).join('')}</div>
      <button type="button" class="book-return" data-act="close-book">${key('Esc')} ${home ? '返回山门' : '返回关内'}</button></article>`
    this.bookSettings()
    this.controlOn = true
    this.dialog.showModal()
  }
  private closeBook() {
    this.controlOn = false
    if (this.dialog.open) this.dialog.close()
    this.dialog.replaceChildren()
  }
  help() {
    if (this.controlOn) this.closeBook()
    else this.openBook('settings')
  }
  titleKey(e: KeyboardEvent) {
    if (e.altKey || e.ctrlKey || e.metaKey) return
    if (!e.repeat) this.hooks.listen()
    if (e.code === 'KeyM' && !e.repeat) this.hooks.mute()
    if (this.dialog.open || !this.canStart) return
    if (e.code === 'Escape' && !e.repeat) {
      e.preventDefault()
      this.openBook('settings')
    } else this.title.key(e)
  }
  get paused() {
    return this.controlOn && this.active?.phase !== 'title'
  }
  get hideCombatHUD() {
    return this.cinematic
  }
  setCraft(b: boolean) {
    this.crafting = b
    if (this.active) this.draw(this.active)
  }
  setJudgeInput(world: World, input: JudgeInput) {
    this.judgeInput = { world, stage: world.stage, input }
  }
  invalidate() {
    this.signature = ''
    this.lastHud = ''
    this.healthReadings.clear()
    this.previousIntent = ''
    this.judgeInput = undefined
    this.crafting = false
    this.seenAudits.clear()
    this.lastOracleMs = 0
    this.lastRecordsHtml = ''
    this.auditStage = 0
    this.watcherRecords.innerHTML = ''
    this.previousWatch = null
    this.lastWhisperAt = -Infinity
    this.whisper.hidden = true
    this.whisper.lastElementChild!.textContent = ''
    this.watcher.hidden = true
  }
  setLoading(value: number, error = '') {
    const p = Math.floor(value * 100)
    if (p !== this.progress || (error && error !== this.loadError)) {
      this.progress = p
      if (error) this.loadError = error
      this.title.loadingState(p, this.canStart, this.loadError)
    }
  }
  get canStart() {
    return this.progress === 100 && this.artReady && !this.loadError
  }
  private interlude(s: World, soul: Soul | undefined, auditOpen: boolean) {
    const v = s.lastVerdict,
      kin = !!s.brothers
    const slot = s.stage === 1 ? 'Q' : 'F'
    const engraving = s.stage === 1 ? (s.souls[0] ? '升阶铭刻 Q 键本命刀魂' : '铭刻 Q 键本命刀魂') : '铭刻 F 键第二刀魂'
    const longNotes =
      (kin
        ? Math.max(v?.brothers?.elder?.length || 0, v?.brothers?.swift?.length || 0) > 76
        : (v?.dialogue?.length || 0) > 100) || (soul?.inscription?.length || 0) > 72 ||
      v?.mind.memory.slice(-2).some(line => line.length > 55)
    const recorded = this.judgeInput
    const input = recorded?.world === s && recorded.stage === s.stage ? recorded.input : undefined
    const nextEffect = s.stage === 1
      ? `${s.ai.law.arenaShrinkLightning ? '断桥雾障收紧' : '断桥留宽道'} · ${foes[s.ai.law.primaryEnemy] || '重盾卫'}镇守`
      : `殿前师父${({ left: '截你左路', right: '截你右路', center: '正面截击' }[s.ai.boss.dashInterceptSide as 'left' | 'right' | 'center'] || '听刃变招')}`
    return `<div class="side-veil"></div><article class="scroll forge ${kin ? 'kin-forge' : ''} ${longNotes ? 'long-notes' : ''}"><div class="forge-reading"><div class="chapter"><i></i> 第${numbers[s.stage]}境 · ${kin ? '寒松断桥' : '山腰古道'}</div><h2>${kin ? '同门嘱刀' : '师父评刀'}<small>破邪铸魂</small></h2>
    ${kin ? `<div class="brother-notes"><section><h3>大师兄 · 沈重山</h3><p>${spoken(v?.brothers?.elder, '把刀递过来。我看看你的手。')}</p></section><section><h3>二师兄 · 陆惊鸿</h3><p>${spoken(v?.brothers?.swift, '过桥小心。')}</p></section></div>` : `<div class="teacher"><span class="seal-small">师</span><p>${spoken(v?.dialogue, '把刀递给我。')}</p></div>`}
    ${v ? npcRecord(s) : ''}</div><div class="forge-writing">
    <label for="intent">将你的破邪执念写入刀中<small>（${engraving}）</small></label><div class="ink"><input id="intent" maxlength="160" autocomplete="off" placeholder="弹反时降下连锁雷霆" value="${esc(this.previousIntent || soul?.intent || '')}"><button data-act="forge" ${this.crafting ? 'disabled' : ''}>${this.crafting ? '铸造中' : '铸造'}</button></div>
    <div class="preset-list">${presets.map(({ name, cue }, i) => `<button data-act="preset" data-index="${i}" aria-label="${name}，${cue}" title="${cue}" ${this.crafting ? 'disabled' : ''}>${name}</button>`).join('')}</div>
    ${soul ? soulMint(soul, slot) : ''}
    <div class="forge-cta-row"><button class="primary" data-act="continue" ${!s.pendingSoul || !v || this.crafting ? 'disabled' : ''}>${s.stage === 1 ? '赴断桥之约' : '赴断刃之约'} ${icon('arrow')}</button><div class="ai-effect-banner" role="note"><strong><i aria-hidden="true">✦</i> AI 推演已改写战局</strong><span>${esc(nextEffect)}${soul ? ` · ${slot} 键「${esc(soul.name)}」已就绪` : ''}</span></div></div></div>
    ${auditDrawer(s, input, auditOpen)}</article>`
  }
  private victory(s: World) {
    const v = s.lastVerdict, record = passRecord(s)
    return `<div class="side-veil"></div><article class="scroll victory"><div class="victory-reading">
     <div class="chapter"><i></i> 断刃关 · ${s.freeTrial ? '演武记录' : '出关诏书'}</div><h2>${esc(v?.title || '师父落款')}</h2><p class="farewell">${dialogue.m_defeat_2}</p><p class="judgment">${spoken(v?.analysis, '师父正在落款。')}</p>
     <div class="seals">${s.souls.map((x: Soul) => `<div><small>刀魂铭牌</small><strong>${esc(x.name)}</strong></div>`).join('')}</div>
     <p class="next">《斩渊 · 序章：断刃关》完 <span>下一卷 · 入世斩渊</span></p>
     </div>
     ${record ? `<section class="hall-of-passes" aria-labelledby="hall-title">
       <div class="pass-title"><strong class="martial-seal">${esc(record.title)}</strong>
       <div class="pass-stats"><span>三劫净用时 <b>${passTime(record.clearSec)}</b></span><span>弹反 <b>${esc(record.parries)}</b></span><span>出关认可 <b>${esc(record.approval)}</b></span></div></div>
       <header><h3 id="hall-title">断刃关 · 破关名录</h3><small class="board-mode"></small></header>
       ${record.clearSec >= 15 && record.clearSec <= 3600 ? `<form><label for="pass-alias">题名山门石碑</label><div class="ink"><input id="pass-alias" maxlength="20" autocomplete="off" value="${defaultAlias}"><button type="submit" disabled>铭刻上榜</button></div></form><p role="status" class="pass-status" hidden></p>` : ''}
       <ol aria-label="破关名录前五名"></ol>
     </section>` : `<div class="record">${s.history.map((h, i) => h ? `<span>第${numbers[i + 1]}劫 <b>${format(h.clearTimeSec)}</b></span>` : '').join('')}</div>`}
     <div class="finish-actions"><button class="primary" data-act="replay">重走三劫 ${icon('arrow')}</button><button class="secondary" data-act="trial">自由试炼</button></div></article>`
  }
  private async inscribePass(form: HTMLFormElement) {
    const button = form.querySelector('button')!
    if (this.active?.phase !== 'victory' || button.disabled) return
    const record = passRecord(this.active)
    if (!record) return
    const input = form.querySelector('input')!
    const alias = [...input.value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').trim()].slice(0, 10).join('') || defaultAlias
    button.disabled = input.readOnly = true
    const board = await loadBoard({ ...record, parries: Math.min(99, record.parries), alias })
    if (!form.isConnected) return
    renderBoard(form.closest<HTMLElement>('.hall-of-passes')!, board)
    const status = form.nextElementSibling as HTMLElement
    status.hidden = false
    status.textContent = '题名已铭刻 · ' + board.mode
    button.textContent = '已铭刻'
    input.value = alias
  }
  private observeCombat(s: World, combatActive: boolean, badgeVisible = combatActive) {
    this.watcher.toggleAttribute('hidden', !badgeVisible)
    if (!badgeVisible) {
      if (this.previousWatch) {
        this.previousWatch = null
        this.whisper.hidden = true
        this.whisper.lastElementChild!.textContent = ''
      }
      if (s.phase !== 'battle') this.lastWhisperAt = -Infinity
      return
    }
    // begin() clears lastVerdict at a gate; ai still holds the verdict governing this fight.
    const onlineModel = ([s.lastVerdict, s.ai, s.pendingSoul, ...s.souls] as ({ provider?: string; model?: string } | null | undefined)[])
      .find(x => x?.provider === 'modelscope-qwen')?.model
    const online = s.lastVerdict?.provider === 'modelscope-qwen' || s.ai.provider === 'modelscope-qwen' ||
      s.pendingSoul?.provider === 'modelscope-qwen' || s.souls.some(soul => soul.provider === 'modelscope-qwen')
    const label = online ? `${modelBadge(onlineModel)} · 宗师观招已连线` : '守关宗师 · 实时观招推演中'
    if (this.watcherLabel.textContent !== label) this.watcherLabel.textContent = label
    for (const item of [s.lastVerdict, s.pendingSoul, ...s.souls] as ({ _audit?: OracleAudit } | null | undefined)[]) {
      if (item && typeof item === 'object' && item._audit && !this.seenAudits.has(item)) {
        this.seenAudits.add(item)
        if (Number.isFinite(item._audit.latencyMs)) this.lastOracleMs = item._audit.latencyMs
      }
    }
    const baseCalls = Math.max(this.seenAudits.size, (s.lastVerdict ? 1 : 0) + (s.pendingSoul ? 1 : 0) + s.souls.length)
    const recordedStats = s.phase === 'interlude' && this.judgeInput?.world === s && this.judgeInput.stage === s.stage
      ? this.judgeInput.input.stats
      : s.stats
    const tactic = s.stage === 1
      ? (s.ai.law.arenaShrinkLightning ? '雾障收紧' : '留宽道') + (s.ai.law.thornsCounterAura ? '·反震' : '')
      : ({ left: '截左路', right: '截右路', center: '正面截击' }[s.ai.boss.dashInterceptSide as 'left' | 'right' | 'center'] || '听刃变阵')
    const msText = this.lastOracleMs > 0 ? (this.lastOracleMs < 1 ? ' · <1 ms' : ` · ${Math.round(this.lastOracleMs)} ms`) : ''
    const inferChip = this.crafting
      ? '<span class="rec-chip rec-infer is-busy"><small>推演记录</small><b>刀魂实时编译中…</b></span>'
      : baseCalls > 0
        ? `<span class="rec-chip rec-infer"><small>推演记录</small>已调 <b>${baseCalls}</b> 次${msText}</span>`
        : `<span class="rec-chip rec-infer"><small>推演记录</small>第${numbers[s.stage]}境实时采集中</span>`
    const recordsHtml = s.phase === 'interlude'
      ? `<span class="rec-chip rec-telemetry"><small>本劫录招</small>左闪 <b>${recordedStats.dodgeLeft}</b> / 右闪 <b>${recordedStats.dodgeRight}</b> · 弹反 <b>${recordedStats.parrySuccessCount}</b> · 贪刀 <b>${recordedStats.greedyHitTaken}</b></span>` +
        `<span class="rec-chip rec-mind"><small>心境变阵</small>执念 <b>${esc(s.ai.mind.concern)}</b> / 认可 <b>${esc(s.ai.mind.approval)}</b> · <b>${esc(tactic)}</b></span>` +
        inferChip
      : `<span class="rec-chip rec-telemetry"><small>实时录招</small>闪 <b>${s.stats.dodgeLeft + s.stats.dodgeRight}</b> · 弹反 <b>${s.stats.parrySuccessCount}</b> · 贪刀 <b>${s.stats.greedyHitTaken}</b></span>` +
        `<span class="rec-chip rec-mind"><small>心境</small>执念 <b>${esc(s.ai.mind.concern)}</b> / 认可 <b>${esc(s.ai.mind.approval)}</b></span>`
    if (this.lastRecordsHtml !== recordsHtml) {
      this.lastRecordsHtml = recordsHtml
      this.watcherRecords.innerHTML = recordsHtml
    }
    if (!combatActive) {
      if (this.previousWatch) {
        this.previousWatch = null
        this.whisper.hidden = true
        this.whisper.lastElementChild!.textContent = ''
      }
      if (s.phase !== 'battle') this.lastWhisperAt = -Infinity
      return
    }
    const now = performance.now(), age = now - this.lastWhisperAt
    const report = s.noticeTime > 0 ? s.notice : ''
    const freshReport = report !== this.previousReport || s.noticeTime > this.previousReportTime
    const newReport = freshReport ? counterReports[report]?.note : ''
    this.previousReport = report
    this.previousReportTime = s.noticeTime
    if (age >= whisperDuration && !this.whisper.hidden) this.whisper.hidden = true
    if (!this.previousWatch) {
      this.previousWatch = { ...s.stats }
      return
    }
    const line = age >= whisperInterval ? newReport || observedMove(this.previousWatch, s.stats) : ''
    for (const field of watchCounters) this.previousWatch[field] = s.stats[field]
    if (!line) return
    this.lastWhisperAt = now
    this.whisper.lastElementChild!.textContent = line
    this.whisper.hidden = false
    this.whisper.getAnimations().forEach(animation => animation.cancel())
    this.whisper.animate([
      { opacity: 0, transform: 'translateX(var(--note-travel))' },
      { opacity: 1, transform: 'none', offset: .1 },
      { opacity: 1, transform: 'none', offset: .78 },
      { opacity: 0, transform: 'none' }
    ], { duration: whisperDuration, easing: 'ease-out', fill: 'forwards' })
  }
  private drawHealth(id: string, actor?: Actor) {
    const owner = actor?.id ?? ''
    const fraction = actor && actor.maxHp > 0 ? Math.max(0, Math.min(1, actor.hp / actor.maxHp)) : 0
    const previous = this.healthReadings.get(id)
    if (previous?.actor === owner && previous.fraction === fraction) return
    const blood = this.hud.querySelector<HTMLElement>('#' + id)!
    const trail = blood.previousElementSibling as HTMLElement, frame = blood.parentElement!
    const damage = previous?.actor === owner && fraction < previous.fraction
    const chasing = trail.getAnimations()
    // A second cut holds the gold at its current painted edge, even halfway through a chase.
    const from = damage && chasing.length ? getComputedStyle(trail).transform : `scaleX(${previous?.fraction ?? fraction})`
    for (const animation of [...chasing, ...frame.getAnimations()]) animation.cancel()
    const to = `scaleX(${fraction})`
    blood.style.transform = trail.style.transform = to
    if (damage) {
      trail.animate([{ transform: from }, { transform: to }], {
        delay: 260, duration: 460, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards'
      })
      frame.animate([
        { borderColor: '#f5f7eb', transform: 'none' },
        { borderColor: '#fff3d1', transform: 'translateX(var(--hit-shift))', offset: .24 },
        { borderColor: '#b8a581', transform: 'translateX(calc(-1 * var(--hit-shift)))', offset: .52 },
        { transform: 'none' }
      ], 180)
    }
    this.healthReadings.set(id, { actor: owner, fraction })
  }
  draw(s: World, playing = this.filmPlaying) {
    this.active = s
    this.panel.hidden = playing || (this.review && s.phase !== 'title')
    const awaken = s.phase === 'battle' && s.stage === 3 && s.enemies[0]?.mode === 'awaken'
    this.phaseBanner.hidden = !awaken
    const cinematic = playing || awaken || ['bridgeIntro', 'bridgeYield', 'draw', 'ending'].includes(s.phase)
    this.filmPlaying = playing
    this.cinematic = cinematic
    const layer = document.getElementById('interface')!
    layer.classList.toggle('is-film', cinematic)
    layer.classList.toggle('is-awakening', awaken)
    if (cinematic && this.controlOn) this.closeBook()
    const combatVisible = s.phase === 'battle' && !cinematic && !this.review
    const badgeVisible = (combatVisible && !this.paused) || (s.phase === 'interlude' && !playing && !this.review)
    this.observeCombat(s, combatVisible && !this.paused, badgeVisible)
    this.hud.hidden = !combatVisible
    this.hud.inert = !combatVisible
    this.hud.classList.toggle('in-battle', combatVisible)
    this.tools.hidden = this.review || cinematic || s.phase === 'title'
    this.title.setActive(s.phase === 'title')
    this.title.element.inert = this.review
    const forgeSoul = s.phase === 'interlude' ? s.pendingSoul ?? s.souls[s.stage - 1] : undefined
    const sig = [
      s.phase,
      s.stage,
      s.lastVerdict?.dialogue,
      !!s.pendingSoul,
      !!s.souls[0],
      s.phase === 'ending' && s.gateOpen > 0.6,
      this.crafting,
      s.phase === 'draw' ? (s.sceneTick < (s.ruleset === '2.0' ? 807 : 49) ? 'a' : 'b') : '',
      s.phase === 'ending' ? (s.sceneTick < 74 ? 'a' : s.sceneTick < 143 ? 'b' : 'c') : ''
    ].join('|')
    if (sig !== this.signature || s.lastVerdict !== this.displayedVerdict || forgeSoul !== this.displayedSoul) {
      this.displayedVerdict = s.lastVerdict
      this.displayedSoul = forgeSoul
      const activeInput = document.activeElement?.id === 'intent',
        old = this.panel.querySelector<HTMLInputElement>('#intent'),
        saved = old?.value,
        existingDrawer = this.signature && this.auditStage === s.stage ? this.panel.querySelector('.ai-audit-drawer') : null,
        auditOpen = existingDrawer ? existingDrawer.hasAttribute('open') : true,
        scrollTop = this.panel.scrollTop,
        auditFocused = document.activeElement?.matches('.ai-audit-drawer summary')
      this.auditStage = s.phase === 'interlude' ? s.stage : 0
      if (old && s.phase === 'interlude') this.previousIntent = saved || this.previousIntent
      this.signature = sig
      this.panel.className = 'story ' + s.phase
      if (s.phase === 'title') this.panel.replaceChildren(this.title.element)
      else if (s.phase === 'interlude') {
        this.panel.innerHTML = this.interlude(s, forgeSoul, auditOpen)
        if (auditFocused) this.panel.querySelector<HTMLElement>('.ai-audit-drawer summary')?.focus({ preventScroll: true })
        if (auditOpen) this.panel.scrollTop = scrollTop
      } else if (s.phase === 'victory') {
        this.panel.innerHTML = this.victory(s)
        const section = this.panel.querySelector<HTMLElement>('.hall-of-passes')
        if (section) void loadBoard().then(board => {
          if (!section.isConnected) return
          renderBoard(section, board)
          const submit = section.querySelector('button')
          if (submit) submit.disabled = false
        })
      }
      else if (s.phase === 'defeat')
        this.panel.innerHTML = `<div class="defeat-shade"></div><article class="defeat-box"><div class="chapter">第${numbers[s.stage]}劫 · ${names[s.stage]}</div><h2>失手</h2><p>「捡起刀。再来。」</p><button class="primary" data-act="retry">再战此劫 ${icon('blade')}</button></article>`
      else if (s.phase === 'bridgeIntro' || s.phase === 'bridgeYield')
        this.panel.innerHTML = `<div class="cinema"><div class="chapter">寒松断桥</div><h2>${s.phase === 'bridgeIntro' ? '同门拦路' : '收刀，让道'}</h2></div>`
      else if (s.phase === 'draw' || s.phase === 'ending') {
        const isDraw = s.phase === 'draw'
        this.panel.innerHTML = `<div class="cinema"><div class="chapter">${isDraw ? '山巅镇渊殿前' : '断刃关 · 终幕'}</div><h2>${isDraw ? '拔拐出刃' : s.gateOpen > 0.6 ? '镇渊门开' : '半寸收刀'}</h2></div>`
      } else {
        this.panel.innerHTML = ''
        this.previousIntent = ''
      }
      if (activeInput && s.phase === 'interlude') {
        const input = this.panel.querySelector<HTMLInputElement>('#intent')
        input?.focus()
        input?.setSelectionRange(input.value.length, input.value.length)
      }
    }
    if (s.phase !== 'battle') {
      if (this.lastHud) {
        this.hud.querySelector('#notice')?.replaceChildren()
        this.lastHud = ''
        this.healthReadings.clear()
      }
      return
    }
    const p = s.player, live = s.enemies.filter(e => e.hp > 0)
    const focused = live.find(e => e.id === s.focusId) || live.find(e => e.id === s.token)
    const marked = focused && focused.parryWindow > 0 ? focused : live.find(e => e.parryWindow > 0)
    const lastFoe = live.length ? undefined : this.healthReadings.get('enemyhp')
    const showingLastCut = lastFoe?.actor && (lastFoe.fraction > 0 || this.hud.querySelector('#enemyloss')?.getAnimations().length)
    const foe = marked || focused || live[0] || (showingLastCut ? s.enemies.find(e => e.id === lastFoe.actor) : undefined)
    if (!this.hud.querySelector('#hp')) {
      const btn = (id: string, key: string, label: string, action: string) =>
        `<button class="ability ${id === 'gourd' ? 'flask-slot' : ''}" data-hold="${action}" aria-label="${label}（${key}）" title="${label}（${key}）" style="--image:url('${esc(this.art['icon_' + id] || '')}')"><i></i><em></em>
          ${['q', 'e', 'ult'].includes(action) ? '<span class="slot-time" hidden></span>' : ''}
          ${action === 'ult' ? '<span class="ult-call" hidden>可破阵</span>' : ''}
          <kbd>${key}</kbd><small class="skill-label">${label}</small></button>`
      this.hud.innerHTML = `<div class="hud-shade"></div><div class="vitals"><div><div class="nameplate">关门弟子 <small id="hpnum"></small></div>${healthTrack('health', 'hp', 'loss')}<div class="bar posture"><i id="post"></i></div></div></div>
        <div class="stage-id"><span id="chapter-id"></span><b id="weather"></b><small id="remaining"></small></div>
        <div class="brother-hud" hidden>${brotherKinds.map((k) => `<div><span id="name-${k}"></span>${healthTrack('enemy', 'hp-' + k, 'loss-' + k)}<div class="bar brother-posture"><i id="post-${k}"></i></div>${executeSeal('execute-' + k)}<small id="yield-${k}" hidden>败退</small></div>`).join('')}</div>
        <div class="enemy-hud"><span id="enemyname"></span>${healthTrack('enemy', 'enemyhp', 'enemyloss')}<div class="bar brother-posture"><i id="enemypost"></i></div>${executeSeal('enemyexecute')}</div>
        <div id="notice" class="notice" role="status"></div><div class="satchel">${btn('gourd', 'E', '灵丹', 'drink')}<div><b id="flasks"></b><small id="gems"></small></div></div>
        <div class="techniques">${btn('slash', '左键/J', '连斩', 'light')}${btn('heavy', '长按/U', '重劈', 'heavy')}${btn('parry', '右键/K', '架刀', 'guard')}${btn('dodge', '空格/⇧', '闪避', 'dodge')}<span class="divider"></span>${btn('soul1', 'Q', '刀魂一', 'q')}${btn('soul2', 'F', '刀魂二', 'e')}${btn('ult', 'V', '刀阵', 'ult')}</div>
        <div class="touch-layout"><div class="touch-pad">${[
          ['↑', 'up'],
          ['←', 'left'],
          ['↓', 'down'],
          ['→', 'right']
        ]
          .map(([n, v]) => `<button data-hold="${v}">${n}</button>`)
          .join('')}</div></div>`
    }
    const warn =
      !live.length && s.stage < 3
        ? s.stage === 1
          ? '前往山门牌坊　·　听师父评刀'
          : '沿桥北行　·　铸第二道刀魂'
        : s.stage === 3 && !s.bossEntered
          ? '踏入殿前广场'
          : foe?.mode === 'windup'
            ? '敌将出招　·　架刀迎击'
            : foe?.mode === 'cast'
              ? '冥火聚形　·　出刀斩破'
              : ''
    const rescue = s.brothers && s.enemies.find((e) => e.mode === 'cover')
    const notice = s.notice.startsWith('断刃二式') || s.souls.some((soul) => soul.name === s.notice)
      ? '' : counterReports[s.notice]?.notice ?? notices[s.notice] ?? s.notice
    const majorConfirm = s.noticeTime > 0 && (s.notice === '一闪　·　断金' || s.notice.startsWith('剑反'))
    const msg = majorConfirm ? notice : marked ? executeCue : rescue ? '沈重山上前掩护' : s.noticeTime > 0 ? notice : warn
    const sigHud = [
      s.stage,
      p.id, p.hp, p.maxHp,
      Math.ceil(p.posture), p.maxPosture,
      Math.floor(s.energy),
      foe?.id,
      foe?.hp, foe?.maxHp,
      foe?.posture, foe?.maxPosture, marked?.id, !!s.brothers,
      ...(s.brothers ? s.enemies.map(e => [e.id, e.hp, e.maxHp, e.posture, e.maxPosture, e.parryWindow > 0, e.mode === 'yield'].join(':')) : []),
      ...s.souls.map((soul) => soul.name + ':' + soul.hue),
      s.flasks,
      s.gems,
      s.pickupSerial,
      live.length,
      msg,
      ...s.soulCooldowns.map((x) => Math.ceil(x / 6))
    ].join('/')
    if (sigHud === this.lastHud) return
    this.lastHud = sigHud
    const el = (id: string) => this.hud.querySelector<HTMLElement>('#' + id)!
    const bar = (id: string, n: number) =>
      (el(id).style.transform = 'scaleX(' + Math.max(0, Math.min(1, n)) + ')')
    el('hpnum').textContent = Math.ceil(p.hp) + ' / ' + p.maxHp
    this.drawHealth('hp', p)
    bar('post', p.posture / p.maxPosture)
    el('chapter-id').textContent = '第' + numbers[s.stage] + '境　·　' + names[s.stage]
    el('weather').textContent = s.brothers ? '寒松断桥' : weather[s.stage]
    el('remaining').textContent =
      s.stage === 3
        ? '殿前试刀'
        : live.length
          ? '巡山邪祟　' + live.length
          : '封印可解'
    const pair = this.hud.querySelector<HTMLElement>('.brother-hud')!
    pair.hidden = !s.brothers
    this.hud.querySelector<HTMLElement>('.enemy-hud')!.hidden = !!s.brothers || !foe
    const enemyPosture = (id: string, actor?: Actor) => {
      const fraction = actor && actor.maxPosture > 0 ? actor.posture / actor.maxPosture : 0
      bar(id, fraction)
      el(id).parentElement!.classList.toggle('near-break', !!actor && actor.hp > 0 && fraction >= .75)
    }
    if (s.brothers) {
      for (const kind of brotherKinds) {
        const a = s.enemies.find(e => e.kind === kind), name = el('name-' + kind)
        name.parentElement!.hidden = !a
        this.drawHealth('hp-' + kind, a)
        if (!a) continue
        name.textContent = foes[kind]
        el('yield-' + kind).hidden = a.mode !== 'yield'
        enemyPosture('post-' + kind, a)
        el('execute-' + kind).hidden = !(a.hp > 0 && a.parryWindow > 0)
      }
      el('remaining').textContent = live.length ? '同门拦路' : '师兄已让道'
    } else {
      el('enemyname').textContent = foe ? (foe.kind === 'sentinel' ? sentinelName(foe.id) : foes[foe.kind]) : ''
      this.drawHealth('enemyhp', foe)
      enemyPosture('enemypost', foe)
      el('enemyexecute').hidden = !marked
    }
    const cue = el('notice')
    cue.classList.toggle('execute-call', !!marked || majorConfirm)
    if (cue.textContent !== msg) cue.textContent = msg
    el('flasks').textContent = '灵丹　' + s.flasks
    el('gems').textContent = '魂玉　' + s.gems
    const bag = this.hud.querySelector<HTMLElement>('.satchel')!
    if (this.lastPickup >= 0 && s.pickupSerial > this.lastPickup) {
      bag.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.19)' }, { transform: 'scale(1)' }], {
        duration: 380
      })
    }
    this.lastPickup = s.pickupSerial
    const freeCast = s.ruleset === '2.0' && s.impactRevision === 1 && (s.duelRevision ?? 0) >= 7
    for (const [i, action] of ['q', 'e', 'ult'].entries()) {
      const b = this.hud.querySelector<HTMLElement>('[data-hold="' + action + '"]')!,
        soul = s.souls[i], ultimate = i === 2,
        locked = !ultimate && !soul, cooldown = s.soulCooldowns[i] || 0
      b.classList.toggle('locked', locked)
      b.classList.toggle('soul-equipped', !ultimate && !!soul)
      b.classList.toggle('soul-ready', !ultimate && !!soul && !cooldown && (freeCast || s.energy >= 18))
      if (soul) b.style.setProperty('--soul-hue', String(safeHue(soul.hue)))
      const arrayReady = ultimate && s.energy >= 80 && s.soulCooldowns[2] === 0
      if (ultimate) {
        b.classList.toggle('array-ready', arrayReady)
        b.querySelector<HTMLElement>('.ult-call')!.hidden = !arrayReady
      }
      b.style.setProperty('--cool', locked ? '100%' : Math.min(100, cooldown / (ultimate ? 520 : 210) * 100) + '%')
      b.style.setProperty('--charge', locked ? '0%' : Math.min(100, s.energy / (ultimate ? 80 : 18) * 100) + '%')
      const timer = b.querySelector<HTMLElement>('.slot-time')!
      timer.hidden = locked || cooldown <= 0
      const seconds = (Math.ceil(cooldown / 6) / 10).toFixed(1)
      if (!timer.hidden) timer.textContent = seconds + 's'
      const full = ultimate ? '八卦镇魂刀阵' : soul?.name || '待铭刻'
      b.querySelector('.skill-label')!.textContent = ultimate ? '镇魂刀阵' : shortInscription(full)
      b.title = `${full}（${['Q', 'F', 'V'][i]}）${arrayReady ? ' · 可破阵' : !timer.hidden ? ' · 冷却 ' + seconds + ' 秒' : ''}`
      b.setAttribute('aria-label', b.title)
    }
  }
  drawProbe(state: World, metrics: { fps: number; p95Ms: number }, input: Input) {
    this.probe.hidden = !this.debug || this.review || this.active?.phase === 'title' || this.cinematic
    if (this.probe.hidden) return
    const p = state.player
    this.probe.textContent = `F3　状态探针\n${metrics.fps.toFixed(1)} FPS　P95 ${metrics.p95Ms.toFixed(1)} ms\n帧 ${state.frame}　${state.phase} / ${state.stage}\n坐标 ${p.x.toFixed(2)}, ${p.z.toFixed(2)}　${p.mode} ${p.age.toFixed(0)}f\n顿帧 ${(p.stop * 1000).toFixed(0)}ms　缓冲 ${state.buffer || '—'}\n进攻令牌 ${state.token || '—'}　师父 ${state.ai.source}\n输入 ${JSON.stringify(input)}\n镜头 ${cameraPresets.length}　种子 ${state.seed}`
    return this.probe
  }
}
