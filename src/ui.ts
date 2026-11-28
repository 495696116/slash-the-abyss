import { type Input, type Soul, type World } from './types'
import { cameraPresets } from './view'
export const names = ['', '试锋', '破执', '断羁']
const weather = ['', '苍蓝暴雨', '紫电雷池', '炽金逆烬']
const numbers = ['', '壹', '贰', '叁']
const signs = ['', 'Ⅰ', 'Ⅱ', 'Ⅲ']
const foes: Record<string, string> = {
  claw: '噬影狂爪',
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
  ['长按左键 / U', '蓄力重劈'],
  ['右键 / K', '架刀 · 起手 0.24 秒弹反'],
  ['空格 / Shift', '闪避 · 可取消出刀'],
  ['Q / E', '第一、第二铭刻刀魂'],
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
  private tools = document.createElement('div')
  private probe = document.createElement('pre')
  private dialog = document.createElement('dialog')
  private signature = ''
  private controlOn = false
  private active: World | null = null
  private crafting = false
  private previousIntent = ''
  debug = false
  review = false
  private lastHud = ''
  constructor(private hooks: Hooks) {
    const layer = document.getElementById('interface')!
    this.stage.className = 'screen-frame'
    this.tools.className = 'tools'
    this.panel.className = 'story'
    this.hud.className = 'hud'
    this.probe.className = 'probe'
    this.probe.hidden = true
    layer.append(this.stage, this.tools, this.hud, this.panel, this.probe, this.dialog)
    this.tools.innerHTML = `<button data-act="mute" class="icon-btn"></button><button data-act="help" class="icon-btn" aria-label="招式谱与暂停" title="招式谱与暂停 (Esc)">${icon('help')}</button>`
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
        this.soundIcon()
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
      if (e.key === 'Enter' && (e.target as HTMLElement).id === 'intent') {
        e.preventDefault()
        this.panel.querySelector<HTMLButtonElement>('[data-act=forge]')?.click()
      }
    })
    layer.addEventListener('pointerdown', (e) => {
      const el = (e.target as Element).closest<HTMLElement>('[data-hold]')
      if (!el) return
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
    const b = this.tools.querySelector('button')!
    b.innerHTML = icon(this.hooks.muted() ? 'mute' : 'sound')
    b.setAttribute('aria-label', this.hooks.muted() ? '开启声音' : '静音')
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
  private title() {
    return `<div class="title-veil"></div><header class="mast"><span class="stamp">断<br>刃</span><span>斩渊录<small>守关纪事</small></span></header>
    <section class="title-copy"><div class="chapter"><i></i> 序章 <span></span> 下山前传</div><h1>斩渊</h1><div class="subtitle"><b></b>断刃关<b></b></div>
    <p class="prologue">「三道杀劫都闯不过，<br>出了这道门，你活不过三息。」</p><button class="primary enter" data-act="start">踏入断界 ${icon('blade')}</button>
    <button class="plain" data-act="help">查阅招式谱 ${icon('help')}</button></section>
    <footer class="title-foot"><span>黑曜石断界台</span><i></i><span>三劫试炼</span></footer>`
  }
  private interlude(s: World) {
    const v = s.lastVerdict,
      soul = s.pendingSoul,
      stat = s.stats
    return `<div class="side-veil"></div><article class="scroll forge"><div class="chapter"><i></i> 第${numbers[s.stage]}劫已破</div><h2>铸魂铭刻</h2>
    <div class="teacher"><span class="seal-small">师</span><p>${esc(v?.dialogue || '刀痕未冷，容为师看一眼你的收势。')}</p></div>
    <div class="attitude"><span>护犊心切 <b>${s.ai.mind.concern}</b></span><span>出关认可 <b>${s.ai.mind.approval}</b></span></div>
    <div class="trace">轻击 ${stat.lightAttackCount}　重击 ${stat.heavyAttackCount}　弹反 ${stat.parrySuccessCount}　余血 ${Math.round(stat.hpRemainingPct)}%</div>
    ${v ? `<p class="law">${s.stage === 1 ? '下劫法则 · ' + (v.law.arenaShrinkLightning ? '紫电锁界　' : '') + (v.law.thornsCounterAura ? '三刀反震　' : '') + foes[v.law.primaryEnemy] : '末劫 · 师父亲自守关'}</p>` : ''}
    <label for="intent">将你的破邪执念写入刀中</label><div class="ink"><input id="intent" maxlength="160" autocomplete="off" placeholder="如：弹反时降下连锁雷霆" value="${esc(this.previousIntent || soul?.intent || '')}"><button data-act="forge" ${this.crafting ? 'disabled' : ''}>${this.crafting ? '铸造中' : '铸造'}</button></div>
    <div class="preset-list">${['绯红三叠浪', '踏影留雷', '黑洞重劈'].map((x, i) => `<button data-act="preset" data-index="${i}" ${this.crafting ? 'disabled' : ''}>${x}</button>`).join('')}</div>
    ${soul ? `<div class="soul-mint"><span style="--h:${soul.hue}">${icon('wave')}</span><div><b>${esc(soul.name)}</b><small>${forms[soul.shape]} · ${triggerNames[soul.trigger]} · ${s.stage === 1 ? 'Q' : 'E'} 键</small></div></div>` : ''}
    <button class="primary" data-act="continue" ${!soul || !v || this.crafting ? 'disabled' : ''}>${s.stage === 1 ? '携魂入雷池' : '赴断刃之约'} ${icon('arrow')}</button></article>`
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
    this.tools.hidden = this.review
    this.panel.hidden = this.review
    this.hud.hidden = this.review
    const sig = [
      s.phase,
      s.stage,
      s.lastVerdict?.dialogue,
      s.pendingSoul?.name,
      s.pendingSoul?.intent,
      this.crafting,
      s.phase === 'draw' ? (s.sceneTick < 49 ? 'a' : 'b') : '',
      s.phase === 'ending' ? (s.sceneTick < 74 ? 'a' : s.sceneTick < 143 ? 'b' : 'c') : ''
    ].join('|')
    if (sig !== this.signature) {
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
      else if (s.phase === 'draw' || s.phase === 'ending') {
        const isDraw = s.phase === 'draw'
        this.panel.innerHTML = `<div class="letterbox"></div><div class="cinema"><div class="chapter">${isDraw ? '第三劫 · 断羁' : '断刃关 · 终幕'}</div><h2>${isDraw ? '拔拐出刃' : s.sceneTick < 74 ? '半寸收刀' : s.sceneTick < 143 ? '归刃入拐' : '镇渊门开'}</h2><p>${isDraw ? (s.sceneTick < 49 ? '「这最后一关，我来守。」' : '「举刀。赢了我，就放你下山。」') : '「下山之后，莫回头，替为师看看太平人间。」'}</p></div>`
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
      if (this.lastHud !== 'off') {
        this.hud.innerHTML = ''
        this.lastHud = 'off'
      }
      return
    }
    const p = s.player,
      live = s.enemies.filter((a) => a.hp > 0),
      foe = s.enemies.find((e) => e.id === s.token) || live[0]
    if (!this.hud.querySelector('#hp')) {
      this.hud.innerHTML = `<div class="hud-shade"></div><div class="vitals"><span class="crest">${icon('seal')}</span><div><div class="nameplate">关门弟子 <small id="hpnum"></small></div><div class="bar health"><i id="hp"></i></div><div class="bar posture"><i id="post"></i></div></div></div>
      <div class="stage-id"><span id="chapter-id"></span><b id="weather"></b><small id="remaining"></small></div><div class="enemy-hud"><span id="enemyname"></span><div class="bar enemy"><i id="enemyhp"></i></div></div>
      <div id="notice" class="notice"></div><div class="souls"><div class="slot"><i>${icon('wave')}</i><div><b id="qname"></b><small id="qstate"></small></div>${key('Q')}</div><div class="slot"><i>${icon('wave')}</i><div><b id="ename"></b><small id="estate"></small></div>${key('E')}</div><div class="bar energy"><i id="energy"></i></div></div>
      <div class="combat-help"><span>${key('J')} 斩</span><span>${key('U')} 重劈</span><span>${key('K')} 弹反</span><span>${key('Space')} 闪避</span></div>
      <div class="touch-layout"><div class="touch-pad">${[
        ['↑', 'up'],
        ['←', 'left'],
        ['↓', 'down'],
        ['→', 'right']
      ]
        .map(([n, v]) => `<button data-hold="${v}">${n}</button>`)
        .join('')}</div><div class="touch-strikes">${[
        ['斩', 'light'],
        ['劈', 'heavy'],
        ['挡', 'guard'],
        ['闪', 'dodge'],
        ['魂一', 'q'],
        ['魂二', 'e']
      ]
        .map(([n, v]) => `<button data-hold="${v}">${n}</button>`)
        .join('')}</div></div>`
    }
    const special: Record<string, string> = {
      awaken: '半血觉醒　·　赤金焚脉',
      rushAim: '三连瞬步　·　侧闪或迎锋',
      waveAim: '破势剑波　·　越过锋线'
    }
    const warn =
      foe && special[foe.mode]
        ? special[foe.mode]
        : foe?.mode === 'windup'
          ? '敌将出招　·　架刀迎击'
          : s.stageTick < 250
            ? 'WASD 接近战影　·　J 连斩，K 架刀'
            : s.stage === 2 && s.stageTick < 460
              ? s.ai.law.arenaShrinkLightning
                ? '紫电收界　·　弹反破盾'
                : '三刀反震　·　重刀破势'
              : ''
    const msg = s.noticeTime > 0 ? s.notice : warn
    const signature = [
      s.stage,
      p.hp | 0,
      p.posture | 0,
      s.energy | 0,
      foe?.id,
      foe?.hp,
      live.length,
      msg,
      s.souls.length,
      ...s.soulCooldowns.map((v) => Math.ceil(v / 60))
    ].join('/')
    if (signature === this.lastHud) return
    this.lastHud = signature
    const txt = (id: string, text: string) => (this.hud.querySelector('#' + id)!.textContent = text)
    const bar = (id: string, n: number) => {
      ;(this.hud.querySelector('#' + id) as HTMLElement).style.transform =
        `scaleX(${Math.max(0, Math.min(1, n))})`
    }
    txt('chapter-id', `第${numbers[s.stage]}劫　${signs[s.stage]}`)
    txt('weather', names[s.stage] + ' · ' + weather[s.stage])
    txt(
      'remaining',
      s.stage === 3
        ? s.bossPhase === 2
          ? '断刃二式　·　赤金焚脉'
          : '断刃一式　·　独腿宗师'
        : '第' + numbers[s.wave] + '阵　邪祟 ' + live.length + ' / ' + s.enemies.length
    )
    txt('hpnum', Math.ceil(p.hp) + ' / ' + p.maxHp)
    bar('hp', p.hp / p.maxHp)
    bar('post', p.posture / p.maxPosture)
    bar('energy', s.energy / 100)
    txt('enemyname', foe ? foes[foe.kind] : '')
    bar('enemyhp', foe ? foe.hp / foe.maxHp : 0)
    txt('notice', msg)
    for (const [i, id] of ['q', 'e'].entries()) {
      txt(id + 'name', s.souls[i]?.name || '未铭刻')
      txt(
        id + 'state',
        s.souls[i]
          ? s.soulCooldowns[i] > 0
            ? Math.ceil(s.soulCooldowns[i] / 60) + ' 秒调息'
            : '可觉醒'
          : `第${numbers[i + 1]}劫后解封`
      )
    }
  }
  drawProbe(state: World, metrics: { fps: number; p95Ms: number }, input: Input) {
    this.probe.hidden = !this.debug || this.review
    if (!this.debug) return
    const p = state.player
    this.probe.textContent = `F3　状态探针\n${metrics.fps.toFixed(1)} FPS　P95 ${metrics.p95Ms.toFixed(1)} ms\n帧 ${state.frame}　${state.phase} / ${state.stage}\n坐标 ${p.x.toFixed(2)}, ${p.z.toFixed(2)}　${p.mode} ${p.age.toFixed(0)}f\n顿帧 ${(p.stop * 1000).toFixed(0)}ms　缓冲 ${state.buffer || '—'}\n进攻令牌 ${state.token || '—'}　师父 ${state.ai.source}\n输入 ${JSON.stringify(input)}\n镜头 ${cameraPresets.length}　种子 ${state.seed}`
  }
}
