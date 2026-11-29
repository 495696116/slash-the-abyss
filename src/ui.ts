import { catalog, type AssetMap } from './library'
import { sentinelName, type Input, type Soul, type World } from './types'
import { cameraPresets } from './view'
export const names = ['', '试锋', '破执', '断羁']
const weather = ['', '山腰残碑古道', '断刃牌坊石桥', '山巅镇渊殿前']
const numbers = ['', '壹', '贰', '叁']
const signs = ['', 'Ⅰ', 'Ⅱ', 'Ⅲ']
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
const presets = ['三道绯红次元剑气波', '闪避原地留雷电爆炸残影', '把周围怪物吸过来的黑洞重劈']
const icons: Record<string, string> = {
  sound: '<path d="M3 9h4l5-4v14l-5-4H3z M15 8c3 2 3 6 0 8m3-11c5 4 5 10 0 14"/>',
  mute: '<path d="M3 9h4l5-4v14l-5-4H3z M16 9l5 6m0-6-5 6"/>',
  help: '<path d="M3 6h18v13H3zM6 9h1m2 0h1m2 0h1m2 0h1m2 0h1M6 12h1m2 0h1m2 0h1m2 0h1m2 0h1M8 16h8"/>',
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
function shortInscription(name: string) {
  const letters = [...name].filter((c) => /[\p{L}\p{N}]/u.test(c))
  return letters.length <= 4 ? letters.join('') : [...letters.slice(0, 2), ...letters.slice(-2)].join('')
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
    <div><dt>心境量化</dt><dd class="npc-mind"><span>护犊执念 <b>${mind.concern}</b></span><span>出关认可 <b>${mind.approval}</b></span></dd></div>
    <div><dt>规则校验生效</dt><dd class="npc-tactics">${tactics
      .filter(Boolean)
      .map((line) => `<span>${esc(line)}</span>`)
      .join('')}</dd></div>
  </dl>`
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
  ['左键 / J', '三段连斩 · 弹反后处决'],
  ['长按左键 / U', '按住 0.26 秒自动重劈'],
  ['右键 / K', '架刀 · 起手 0.24 秒弹反'],
  ['空格 / Shift', '闪避 · 收身后 0.38 秒内轻击追斩'],
  ['中键 / Tab', '锁敌或解锁 · 滚轮切换对手'],
  ['Q / F', '第一、第二铭刻刀魂'],
  ['V', '八卦镇魂刀阵 · 召下八柄镇魂巨剑，消耗八成魂力'],
  ['E / R', '饮用灵丹 · 回复四十五点气血'],
  ['F3', '状态与输入探针'],
  ['M / Esc', '声音 / 暂停与招式谱']
]
export interface Hooks {
  start(): void
  command(c: Input['command']): void
  forge(s: string): void
  mute(): void
  muted(): boolean
  replay(): void
  camera(id: string): void
  hold(action: string, down: boolean): void
}
export class UI {
  private stage = document.createElement('div')
  private panel = document.createElement('div')
  private hud = document.createElement('div')
  private phaseBanner = document.createElement('div')
  private tools = document.createElement('div')
  private probe = document.createElement('pre')
  private dialog = document.createElement('dialog')
  private progress = 0
  private art: AssetMap = {}
  private artReady = false
  private loadError = ''
  private lastPickup = -1
  private signature = ''
  private displayedVerdict: World['lastVerdict'] = null
  private controlOn = false
  private active: World | null = null
  private crafting = false
  private previousIntent = ''
  debug = false
  review = false
  private lastHud = ''
  constructor(private hooks: Hooks) {
    const layer = document.getElementById('interface')!
    void catalog
      .then(async (lib) => {
        this.art = lib.ui
        await Promise.all(
          Object.values(this.art).map((url) => {
            const img = new Image()
            img.src = url
            return img.decode()
          })
        )
        this.artReady = true
        this.signature = ''
      })
      .catch(() => {
        this.loadError = '题签读取失败，请刷新重试'
      })
    this.stage.className = 'screen-frame'
    this.tools.className = 'tools'
    this.panel.className = 'story'
    this.hud.className = 'hud'
    this.probe.className = 'probe'
    this.probe.hidden = true
    this.phaseBanner.className = 'phase-challenge'
    this.phaseBanner.hidden = true
    this.phaseBanner.innerHTML = '<span>萧断岳 · 断刃二式：</span><strong>焚渊裂岳</strong>'
    layer.append(this.stage, this.tools, this.hud, this.panel, this.phaseBanner, this.probe, this.dialog)
    this.tools.innerHTML = `<span class="ai-status" aria-live="polite"></span><button data-act="mute" class="icon-btn"></button><button data-act="help" class="icon-btn" aria-label="招式谱与暂停" title="招式谱与暂停 (Esc)">${icon('help')}</button>`
    this.soundIcon()
    this.dialog.innerHTML = `<div class="book"><button data-act="help" class="close icon-btn" aria-label="关闭招式谱">${icon('close')}</button><div class="chapter">断刃关武备录</div><h2>招式谱</h2><div class="moves">${controls.map(([a, b]) => `<div>${key(a)}<span>${b}</span></div>`).join('')}</div><button class="primary" data-act="help">返回关内 ${icon('arrow')}</button></div>`
    this.dialog.addEventListener('cancel', (e) => {
      e.preventDefault()
      this.help()
    })
    layer.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLButtonElement>('button[data-act]')
      if (!b || b.disabled) return
      const act = b.dataset.act!
      if (act === 'start') hooks.start()
      else if (act === 'mute') {
        hooks.mute()
      } else if (act === 'help') this.help()
      else if (act === 'retry' || act === 'trial' || act === 'continue') hooks.command(act)
      else if (act === 'replay') hooks.replay()
      else if (act === 'forge' || act === 'preset') {
        const input = document.getElementById('intent') as HTMLInputElement | null
        const text = act === 'preset' ? presets[Number(b.dataset.index)] : (input?.value || '').trim()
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
  }
  help() {
    this.controlOn = !this.controlOn
    if (this.controlOn && !this.dialog.open) this.dialog.showModal()
    else if (this.dialog.open) this.dialog.close()
  }
  get paused() {
    return this.controlOn
  }
  setCraft(b: boolean) {
    this.crafting = b
    if (this.active) this.draw(this.active)
  }
  invalidate() {
    this.signature = ''
    this.lastHud = ''
    this.previousIntent = ''
    this.crafting = false
  }
  setLoading(value: number, error = '') {
    const p = Math.floor(value * 100)
    if (p !== this.progress || (error && error !== this.loadError)) {
      this.progress = p
      if (error) this.loadError = error
      this.signature = ''
    }
  }
  get canStart() {
    return this.progress === 100 && this.artReady && !this.loadError
  }
  private title() {
    const title = this.art['title-zhanyuan']
    return `<section class="mountain-cover"><h1>${title ? `<img src="${esc(title)}" alt="斩渊">` : '斩渊'}</h1><div class="cover-sub"><i></i>断 刃 关<i></i></div></section>
    <div class="cover-actions">${this.canStart ? `<button class="enter-gate" data-act="start"><i></i>点击踏入山门<i></i></button>` : `<div class="load-rail" role="progressbar" aria-valuenow="${this.progress}"><i style="width:${this.progress}%"></i></div><small>${this.loadError ? '载入中断，请刷新重试' : '风雪入卷　' + this.progress + '%'}</small>`}</div>`
  }
  private interlude(s: World) {
    const v = s.lastVerdict,
      soul = s.pendingSoul,
      kin = !!s.brothers
    const longNotes =
      (kin
        ? Math.max(v?.brothers?.elder?.length || 0, v?.brothers?.swift?.length || 0) > 76
        : (v?.dialogue?.length || 0) > 100) || (soul?.inscription?.length || 0) > 72
    return `<div class="side-veil"></div><article class="scroll forge ${kin ? 'kin-forge' : ''} ${longNotes ? 'long-notes' : ''}"><div class="chapter"><i></i> 第${numbers[s.stage]}境 · ${kin ? '寒松断桥' : '山腰古道'}</div><h2>${kin ? '同门嘱刀' : '师父评刀'}<small>铸魂铭刻</small></h2>
    ${kin ? `<div class="brother-notes"><section><h3>大师兄 · 沈重山</h3><p>${esc(v?.brothers?.elder || '把刀递过来，让我看看你的虎口。')}</p></section><section><h3>二师兄 · 陆惊鸿</h3><p>${esc(v?.brothers?.swift || '慢着，师兄还有句话。')}</p></section></div>` : `<div class="teacher"><span class="seal-small">师</span><p>${esc(v?.dialogue || '刀痕未冷，容为师看一眼你的收势。')}</p></div>`}
    ${v ? npcRecord(s) : ''}
    <label for="intent">将你的破邪执念写入刀中</label><div class="ink"><input id="intent" maxlength="160" autocomplete="off" placeholder="弹反时降下连锁雷霆" value="${esc(this.previousIntent || soul?.intent || '')}"><button data-act="forge" ${this.crafting ? 'disabled' : ''}>${this.crafting ? '铸造中' : '铸造'}</button></div>
    <div class="preset-list">${['绯红三叠浪', '踏影留雷', '黑洞重劈'].map((x, i) => `<button data-act="preset" data-index="${i}" ${this.crafting ? 'disabled' : ''}>${x}</button>`).join('')}</div>
    ${soul ? `<div class="soul-mint"><span style="--h:${soul.hue}">${icon('wave')}</span><div><b>${esc(soul.name)}</b><small>${forms[soul.shape]} · ${triggerNames[soul.trigger]} · ${s.stage === 1 ? 'Q' : 'F'} 键</small>${soul.inscription ? `<small class="inscription">${esc(soul.inscription)}</small>` : ''}</div></div>` : ''}
    <button class="primary" data-act="continue" ${!soul || !v || this.crafting ? 'disabled' : ''}>${s.stage === 1 ? '赴断桥之约' : '赴断刃之约'} ${icon('arrow')}</button></article>`
  }
  private victory(s: World) {
    const v = s.lastVerdict
    return `<div class="side-veil"></div><article class="scroll victory"><div class="chapter"><i></i> 断刃关 · 出关诏书</div><h2>${esc(v?.title || '宗师落印')}</h2><p class="farewell">「下山之后，莫回头，<br>替为师看看太平人间。」</p><p class="judgment">${esc(v?.analysis || '师父正提笔写下三劫战评……')}</p>
     <div class="seals">${s.souls.map((x: Soul) => `<div><small>刀魂铭牌</small><strong>${esc(x.name)}</strong></div>`).join('')}</div>
     <div class="record">${s.history.map((h, i) => `<span>第${numbers[i + 1]}劫 <b>${format(h.clearTimeSec)}</b></span>`).join('')}</div>
     <p class="next">《斩渊 · 序章：断刃关》完<br><span>下一卷：入世斩渊</span></p>
     <div class="finish-actions"><button class="primary" data-act="replay">重走三劫 ${icon('arrow')}</button><button class="secondary" data-act="trial">自由试炼</button></div></article>`
  }
  draw(s: World) {
    this.active = s
    const status = this.tools.querySelector<HTMLElement>('.ai-status')!
    const label = '✦ 断刃观招 · 实时推演'
    if (status.textContent !== label) status.textContent = label
    status.hidden = s.phase === 'title'
    this.tools.hidden = this.review
    this.panel.hidden = this.review
    this.hud.hidden = this.review
    const awaken = s.phase === 'battle' && s.stage === 3 && s.enemies[0]?.mode === 'awaken'
    this.phaseBanner.hidden = !awaken
    if (awaken) {
      const age = s.enemies[0].age
      this.phaseBanner.style.setProperty('--ink', String(Math.min(1, age / 12, Math.max(0, (84 - age) / 22))))
      this.phaseBanner.style.setProperty('--sweep', Math.max(0, 1 - age / 15) * 13 + '%')
      this.phaseBanner.style.setProperty('--wash', Math.min(130, Math.max(0, age - 57) * 5) + '%')
    }
    const cinematic =
      s.phase === 'bridgeIntro' ||
      s.phase === 'bridgeYield' ||
      s.phase === 'draw' ||
      s.phase === 'ending' ||
      (s.stage === 3 && s.bossEntered && s.enemies[0]?.mode === 'awaken')
    document.getElementById('interface')!.classList.toggle('is-film', cinematic)
    const combatVisible = s.phase === 'battle' && !cinematic && !this.review
    this.hud.inert = !combatVisible
    this.hud.classList.toggle('in-battle', combatVisible)
    this.tools.hidden = this.review || cinematic
    const sig = [
      s.phase,
      s.stage,
      s.lastVerdict?.dialogue,
      s.pendingSoul?.name,
      s.pendingSoul?.intent,
      s.phase === 'ending' && s.gateOpen > 0.6,
      this.crafting,
      s.phase === 'draw' ? (s.sceneTick < (s.ruleset === '2.0' ? 807 : 49) ? 'a' : 'b') : '',
      s.phase === 'ending' ? (s.sceneTick < 74 ? 'a' : s.sceneTick < 143 ? 'b' : 'c') : ''
    ].join('|')
    if (sig !== this.signature || s.lastVerdict !== this.displayedVerdict) {
      this.displayedVerdict = s.lastVerdict
      const activeInput = document.activeElement?.id === 'intent',
        old = this.panel.querySelector<HTMLInputElement>('#intent'),
        saved = old?.value
      if (old && s.phase === 'interlude') this.previousIntent = saved || this.previousIntent
      this.signature = sig
      this.panel.className = 'story ' + s.phase
      if (s.phase === 'title') this.panel.innerHTML = this.title()
      else if (s.phase === 'interlude') this.panel.innerHTML = this.interlude(s)
      else if (s.phase === 'victory') this.panel.innerHTML = this.victory(s)
      else if (s.phase === 'defeat')
        this.panel.innerHTML = `<div class="defeat-shade"></div><article class="defeat-box"><div class="chapter">第${numbers[s.stage]}劫 · ${names[s.stage]}</div><h2>刀意未绝</h2><p>「捡起你的刀。为师还等着看下一招。」</p><button class="primary" data-act="retry">再战此劫 ${icon('blade')}</button></article>`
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
    if (s.phase !== 'battle') return
    const p = s.player,
      live = s.enemies.filter((e) => e.hp > 0),
      foe = live.find((e) => e.id === s.focusId) || live.find((e) => e.id === s.token) || live[0]
    if (!this.hud.querySelector('#hp')) {
      const btn = (id: string, key: string, label: string, action: string) =>
        `<button class="ability ${id === 'gourd' ? 'flask-slot' : ''}" data-hold="${action}" aria-label="${label}（${key}）" title="${label}（${key}）" style="--image:url('${esc(this.art['icon_' + id] || '')}')"><i></i><em></em><kbd>${key}</kbd><small class="skill-label">${label}</small></button>`
      this.hud.innerHTML = `<div class="hud-shade"></div><div class="vitals"><div><div class="nameplate">关门弟子 <small id="hpnum"></small></div><div class="bar health"><i id="loss"></i><i id="hp"></i></div><div class="bar posture"><i id="post"></i></div></div></div>
        <div class="stage-id"><span id="chapter-id"></span><b id="weather"></b><small id="remaining"></small></div>
        <div class="brother-hud" hidden>${['elder', 'swift'].map((k) => `<div><span id="name-${k}"></span><div class="bar enemy"><i id="hp-${k}"></i></div><div class="bar brother-posture"><i id="post-${k}"></i></div><small id="yield-${k}" hidden>败退</small></div>`).join('')}</div>
        <div class="enemy-hud"><span id="enemyname"></span><div class="bar enemy"><i id="enemyhp"></i></div><div class="bar brother-posture"><i id="enemypost"></i></div></div>
        <div id="notice" class="notice"></div><div class="satchel">${btn('gourd', 'E', '灵丹', 'drink')}<div><b id="flasks"></b><small id="gems"></small></div></div>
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
    const msg = rescue ? '镇岳横刀　·　护师弟' : s.noticeTime > 0 ? s.notice : warn
    const sigHud = [
      s.stage,
      Math.ceil(p.hp),
      Math.ceil(p.posture),
      Math.floor(s.energy),
      foe?.id,
      foe?.hp,
      foe?.posture,
      ...(s.brothers ? s.enemies.map((x) => x.hp + '/' + x.posture) : []),
      ...s.souls.map((soul) => soul.name),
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
    bar('hp', p.hp / p.maxHp)
    bar('loss', p.hp / p.maxHp)
    bar('post', p.posture / p.maxPosture)
    el('chapter-id').textContent = '第' + numbers[s.stage] + '境　·　' + names[s.stage]
    el('weather').textContent = s.brothers ? '寒松断桥' : weather[s.stage]
    el('remaining').textContent =
      s.stage === 3
        ? s.bossPhase === 2
          ? '断刃二式 · 赤金焚脉'
          : '师徒最后一约'
        : live.length
          ? '巡山邪祟　' + live.length
          : '封印可解'
    const pair = this.hud.querySelector<HTMLElement>('.brother-hud')!
    pair.hidden = !s.brothers
    this.hud.querySelector<HTMLElement>('.enemy-hud')!.hidden = !!s.brothers
    if (s.brothers)
      for (const a of s.enemies) {
        el('name-' + a.kind).textContent = foes[a.kind]
        el('yield-' + a.kind).hidden = a.mode !== 'yield'
        bar('post-' + a.kind, a.posture / a.maxPosture)
        bar('hp-' + a.kind, a.hp / a.maxHp)
      }
    if (s.brothers) el('remaining').textContent = live.length ? '同门拦路' : '师兄已让道'
    el('enemyname').textContent = foe ? (foe.kind === 'sentinel' ? sentinelName(foe.id) : foes[foe.kind]) : ''
    bar('enemyhp', foe ? foe.hp / foe.maxHp : 0)
    bar('enemypost', foe ? foe.posture / foe.maxPosture : 0)
    el('notice').textContent = msg
    el('flasks').textContent = '灵丹　' + s.flasks
    el('gems').textContent = '魂玉　' + s.gems
    const bag = this.hud.querySelector<HTMLElement>('.satchel')!
    if (this.lastPickup >= 0 && s.pickupSerial > this.lastPickup) {
      bag.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.19)' }, { transform: 'scale(1)' }], {
        duration: 380
      })
    }
    this.lastPickup = s.pickupSerial
    for (const [i, action] of ['q', 'e', 'ult'].entries()) {
      const b = this.hud.querySelector<HTMLElement>('[data-hold="' + action + '"]')!,
        locked = i < 2 && !s.souls[i]
      b.classList.toggle('locked', locked)
      b.style.setProperty(
        '--cool',
        locked ? '100%' : ((s.soulCooldowns[i] || 0) / (i === 2 ? 520 : 265)) * 100 + '%'
      )
      b.style.setProperty('--charge', Math.min(100, (s.energy / (i === 2 ? 80 : 18)) * 100) + '%')
      const full = i === 2 ? '八卦镇魂刀阵' : s.souls[i]?.name || '待铭刻'
      b.querySelector('.skill-label')!.textContent = i === 2 ? '镇魂刀阵' : shortInscription(full)
      b.title = `${full}（${['Q', 'F', 'V'][i]}）`
      b.setAttribute('aria-label', b.title)
    }
  }
  drawProbe(state: World, metrics: { fps: number; p95Ms: number }, input: Input) {
    this.probe.hidden = !this.debug || this.review
    if (!this.debug) return
    const p = state.player
    this.probe.textContent = `F3　状态探针\n${metrics.fps.toFixed(1)} FPS　P95 ${metrics.p95Ms.toFixed(1)} ms\n帧 ${state.frame}　${state.phase} / ${state.stage}\n坐标 ${p.x.toFixed(2)}, ${p.z.toFixed(2)}　${p.mode} ${p.age.toFixed(0)}f\n顿帧 ${(p.stop * 1000).toFixed(0)}ms　缓冲 ${state.buffer || '—'}\n进攻令牌 ${state.token || '—'}　师父 ${state.ai.source}\n输入 ${JSON.stringify(input)}\n镜头 ${cameraPresets.length}　种子 ${state.seed}`
  }
}
