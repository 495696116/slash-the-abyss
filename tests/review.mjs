import assert from 'node:assert/strict'
import { access, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright'
import sharp from 'sharp'
import { duelist } from './duelist.mjs'
import { verifyMechanics, verifyMountainCombat } from './mechanics.mjs'

const url = process.env.PREVIEW_URL || 'http://127.0.0.1:4399'
const destination =
  process.env.REVIEW_DIR || '/Users/qiaoran/Workspace/Personal/魔搭AI造游戏大赛/03-提交物料/v3-review-1280w'
await mkdir(destination, { recursive: true })
const installed = await access('/Applications/Google Chrome.app').then(
  () => true,
  () => false
)
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || (installed ? 'chrome' : undefined),
  args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : []
})
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
const errors = [],
  external = [],
  oracles = [],
  photos = [],
  grips = [],
  terraces = []
let wetStone
const npc = { panels: [], nextBattle: {} }
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => {
  if (m.type() === 'error' || /PropertyBinding.*No target|Shader Error/.test(m.text())) errors.push(m.text())
})
page.on('request', (r) => {
  if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== new URL(url).origin) external.push(r.url())
})
page.on('response', async (r) => {
  if (/\/api\/(forge-soul|master-judge)$/.test(r.url()))
    oracles.push({ route: new URL(r.url()).pathname, status: r.status(), source: (await r.json()).source })
})
const state = () => page.evaluate(() => window.__ZHANYUAN_DEBUG__.getState())
const step = (frames, input = {}) =>
  page.evaluate(([n, i]) => window.__ZHANYUAN_DEBUG__.step(n, i), [frames, input])
async function verifyGrips(frame, ids = ['student', 'master']) {
  const { actors, surfaces } = await page.evaluate(() => {
    const d = window.__ZHANYUAN_DEBUG__
    d.renderFrame()
    return { actors: d.getState().assetDetails, surfaces: d.measureHands() }
  })
  for (const who of ids) {
    const actor = actors[who],
      g = actor.grip,
      skin = surfaces[who]
    const [body, weapon] = who.startsWith('shade-')
      ? ['C06', 'W06']
      : {
          student: ['C01', 'W01'],
          elder: ['C04', 'W04'],
          swift: ['C05', 'W05'],
          master: ['C02', actor.weapon]
        }[who]
    assert.equal(actor.bodyId, body, frame + ' ' + who + ' body')
    assert.equal(g.id, weapon, frame + ' ' + who + ' blade')
    assert.equal(g.parent, 'RightHand', frame + ' ' + who)
    const error = Math.hypot(...g.grip.map((coord, i) => coord - g.wrist[i]))
    assert.ok(error <= (who === 'student' ? .068 : .08), JSON.stringify({ frame, who, g }))
    const edgeMeters = Math.hypot(...g.tip.map((coord, i) => coord - g.grip[i]))
    assert.ok(edgeMeters > 0.72 && edgeMeters < 1.6, JSON.stringify({ frame, who, edgeMeters }))
    if (g.id !== 'W02')
      assert.ok((g.carried ? g.axisForearmDot >= -.1 : Math.abs(g.axisForearmDot) < .015) &&
        g.tipThumbDot > .99, JSON.stringify({ frame, who, g }))
    if (/^W0[456]$/.test(g.id)) assert.ok(g.edgeForearmDot > 0.99, JSON.stringify({ frame, who, g }))
    assert.ok(
      skin.weightedVertices > 30 && skin.nearestHandSurface < 0.047 && skin.maxHandReach < 0.27,
      JSON.stringify({ frame, who, skin })
    )
    grips.push({ frame, who, body, clip: actor.activeClip, edgeMeters, ...g, ...skin })
  }
}
function verifyTerrace(s) {
  const dist = s.terracePillars.map((p) => Math.hypot(s.master.x - p.x, s.master.z - p.z))
  assert.ok(
    dist.every((n) => n > 2.4),
    JSON.stringify({ stage: s.stage, dist })
  )
  terraces.push({ stage: s.stage, position: [s.master.x, s.master.z], pillarDistances: dist })
}
async function shot(name, camera = 'auto', hud = true) {
  await page.evaluate(
    ([preset, visible]) => {
      const d = window.__ZHANYUAN_DEBUG__
      d.setCaptureResolution()
      d.setReviewHUD(visible)
      d.setCameraPreset(preset)
      d.renderFrame()
    },
    [camera, hud]
  )
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
  await page.waitForTimeout(430)
  if (name.startsWith('08')) {
    const layout = await page.evaluate(() => {
      const banner = document.querySelector('.phase-challenge').getBoundingClientRect()
      const subjects = window.__ZHANYUAN_DEBUG__.frameSubjects()
      const bar = parseFloat(getComputedStyle(document.querySelector('#interface'), '::after').height)
      return { center: (banner.top + banner.bottom) / (2 * innerHeight), bottom: banner.bottom, bar,
        bannerText: document.querySelector('.phase-challenge').textContent.trim(),
        hudVisible: document.querySelector('.hud').getClientRects().length > 0,
        subtitleVisible: document.querySelector('.awakening-line').getClientRects().length > 0,
        heads: ['student', 'master'].map(id => subjects[id].head[1] * innerHeight),
        footClearance: ['student', 'master'].map(id => innerHeight * (1 - subjects[id].root[1]) - bar) }
    })
    assert.ok(layout.center >= .13 && layout.center <= .17 && layout.heads.every(y => y - layout.bottom >= 6), JSON.stringify(layout))
    assert.ok(layout.footClearance.every(gap => gap >= 6), JSON.stringify(layout))
    assert.ok(layout.bar > 0 && !layout.bannerText && !layout.hudVisible && !layout.subtitleVisible, JSON.stringify(layout))
  }
  const jpg = await sharp(await page.screenshot())
    .resize(1280)
    .jpeg({ quality: 96, mozjpeg: true, chromaSubsampling: '4:4:4' })
    .toBuffer()
  const meta = await sharp(jpg).metadata(),
    stat = await sharp(jpg).stats()
  if (name.startsWith('10')) {
    const pixels = await sharp(jpg)
      .extract({ left: 16, top: 552, width: 243, height: 85 })
      .removeAlpha()
      .raw()
      .toBuffer()
    const luma = []
    let white = 0
    for (let i = 0; i < pixels.length; i += 3) {
      const r = pixels[i],
        g = pixels[i + 1],
        b = pixels[i + 2]
      luma.push(0.2126 * r + 0.7152 * g + 0.0722 * b)
      if (r > 235 && g > 235 && b > 229) white++
    }
    luma.sort((a, b) => a - b)
    wetStone = {
      region: [16, 552, 243, 85],
      p99Luma: luma[Math.floor(0.99 * luma.length)],
      neutralWhitePixels: white,
      sampledPixels: luma.length
    }
    assert.ok(wetStone.p99Luma < 225 && white / luma.length < 0.001, JSON.stringify(wetStone))
  }
  assert.equal(meta.width, 1280)
  assert.equal(meta.height, 720)
  assert.ok(stat.entropy > 4)
  const file = name + '.jpg'
  await writeFile(path.join(destination, file), jpg)
  photos.push(file)
  await page.evaluate(() => {
    const d = window.__ZHANYUAN_DEBUG__
    d.setReviewHUD(true)
    d.setCameraPreset('auto')
  })
}
async function fight(until) {
  const result = await page.evaluate((goal) => {
    const d = window.__ZHANYUAN_DEBUG__
    let s = d.getState()
    for (let i = 0; i < 12000; i += 3) {
      if (s.brothers) {
        const active = s.enemies.filter((a) => a.hp > 0 && ['windup', 'strike'].includes(a.mode))
        if (active.length > 1 || s.effects.some((e) => e.type === 'vanish'))
          throw Error('断桥危技或败退规则异常')
      }
      const cut = s.effects.find((e) => ['slash', 'heavySlash'].includes(e.type) && e.age >= 2 && e.age < 5)
      if (goal === 'masterWindup' && s.stage === 3 && s.master.mode === 'windup') {
        return { met: true, frame: s.frame, feint: s.master.feint, ticks: s.master.duration }
      }
      if (goal === 'forgedWave' && s.effects.some((e) => e.type === 'wave_triple' && e.age >= 17 && e.age < 24))
        return { met: true, frame: s.frame }
      if (
        goal === 'masterCut' &&
        s.stage === 3 &&
        s.master.mode === 'strike' &&
        s.master.age >= 3 &&
        s.master.age < 14
      )
        return { met: true, frame: s.frame }
      const hit = s.effects.find(
        (e) => e.type === 'bladeImpact' && e.source === s.player.id && e.age === cut?.age
      )
      if (
        goal === 'patrol' &&
        s.enemies.some((a) => a.mode === 'windup' && Math.hypot(a.x - s.player.x, a.z - s.player.z) < 3.4)
      )
        return { met: true, frame: s.frame }
      if (goal === 'cut' && cut && hit && s.player.combo >= 1 && s.player.stop > 0) {
        d.renderFrame()
        return {
          met: true,
          frame: s.frame,
          combo: s.player.combo,
          hit: hit.id,
          age: hit.age,
          damage: hit.damage,
          victim: s.enemies.find((a) => a.id === hit.owner),
          contact: d.impactEvidence(hit.id)
        }
      }
      if (
        goal === 'drop' &&
        s.drops.some((item) => item.age >= 58 && item.flight < 0) &&
        !s.effects.some((e) => e.type === 'sword_judgment' && e.age < e.life - 4)
      )
        return { met: true, frame: s.frame }
      if (
        goal === 'bridge' &&
        s.stage === 2 &&
        s.player.mode === 'guard' &&
        s.enemies.find((a) => a.id === 'elder')?.mode === 'cover' &&
        s.effects.some((e) => e.type === 'enemySlash' && e.age >= 2 && e.age < 9) &&
        s.enemies.every((a) => a.hp > 0)
      )
        return { met: true, frame: s.frame }
      if (goal === 'awaken' && s.bossPhase === 2 && s.master.mode === 'awaken' && s.master.age >= 13)
        return { met: true, frame: s.frame }
      if (
        goal === 'bossParry' &&
        s.bossPhase === 2 &&
        s.player.mode === 'guard' &&
        s.effects.some((e) => e.type === 'parry' && e.owner === 'master' && e.age >= 2 && e.age < 7)
      )
        return { met: true, frame: s.frame, masterMove: s.master.mode, playerMove: s.player.mode }
      if (goal === 'salute' && s.phase === 'bridgeYield' && s.sceneTick >= 132)
        return { met: true, frame: s.frame }
      if (s.phase === 'bridgeIntro' || s.phase === 'bridgeYield') {
        s = d.step(3, {})
        continue
      }
      if (s.phase !== 'battle')
        return { met: goal === s.phase, frame: s.frame, phase: s.phase, hp: s.player.hp, stage: s.stage }
      let input = window.reviewDuelist(s)
      if (s.stage === 1 && s.stats.dodgeCount < 12 && s.player.cooldown === 0) {
        input = { dodge: true, x: s.player.x > 2 ? -1 : 1, z: -0.35 }
      } else if (
        s.stage === 1 &&
        !s.enemies.some((e) => e.hp > 0) &&
        s.stats.dodgeCount < s.stats.parryAttemptCount * 2 + 3
      ) {
        input = { x: s.player.x > 1 ? -1 : 1, dodge: s.player.cooldown === 0 }
      } else if (s.player.hp < 76 && s.flasks > 0) input.drink = true
      const near = s.enemies.some((e) => e.hp > 0 && Math.hypot(e.x - s.player.x, e.z - s.player.z) < 3.1)
      if (s.stage > 1 && s.bossEntered !== false && near && s.energy >= 85 && s.soulCooldowns[2] === 0)
        input.ult = true
      const groundDrop = s.drops.find((d) => d.flight < 0)
      if (goal === 'drop' && groundDrop) {
        const dx = s.player.x - groundDrop.x - groundDrop.dx,
          dz = s.player.z - groundDrop.z - groundDrop.dz
        if (Math.hypot(dx, dz) < 4.3)
          input = {
            x: Math.abs(dx) > 0.25 ? Math.sign(dx) : 0,
            z: Math.abs(dz) > 0.25 ? Math.sign(dz) : 1,
            dodge: s.player.cooldown === 0
          }
      }
      s = d.step(3, input)
    }
    return { met: false, goal, phase: s.phase, stage: s.stage, player: s.player, foes: s.enemies }
  }, until)
  assert.ok(result.met, JSON.stringify(result))
  return result
}
async function forge(stage) {
  await page.waitForFunction(() => !!window.__ZHANYUAN_DEBUG__.getState().lastVerdict)
  if (stage === 1) await page.getByRole('button', { name: '绯红三叠浪' }).click()
  else {
    await page.getByLabel('将你的破邪执念写入刀中').fill('每次弹反，沿刀身迸出的赤金雷火连锁贯穿群敌')
    await page.getByRole('button', { name: '铸造', exact: true }).click()
  }
  await page.waitForFunction(() => !!window.__ZHANYUAN_DEBUG__.getState().pendingSoul)
  const verdict = (await state()).lastVerdict
  const panel = await page.locator('.npc-record').evaluate((el) => ({
    badges: [...el.querySelectorAll('dt')].map((x) => x.textContent),
    memory: [...el.querySelectorAll('.npc-memory span')].map((x) => x.title),
    mind: [...el.querySelectorAll('.npc-mind b')].map((x) => Number(x.textContent)),
    tactic: el.querySelector('.npc-tactics').innerText
  }))
  assert.deepEqual(panel.memory, verdict.mind.memory.slice(-2))
  assert.deepEqual(panel.mind, [verdict.mind.concern, verdict.mind.approval])
  npc.panels.push({ stage, ...panel, law: verdict.law, boss: verdict.boss })
}
try {
  await page.addInitScript({ content: 'window.reviewDuelist=' + duelist.toString() })
  await page.goto(url)
  await page.waitForFunction(() => window.__ZHANYUAN_DEBUG__?.getState().ready)
  await page.locator('[data-act=start]').waitFor()
  const entry = await state()
  assert.equal(entry.renderer, 'WebGL2')
  const audioCounts = Object.fromEntries(
    Object.entries(entry.presentation.audio).map(([category, map]) => [category, Object.keys(map).length])
  )
  assert.deepEqual(audioCounts, { voice: 18, music: 4, sfx: 4 })
  assert.equal(entry.grassInstances, 60000)
  assert.equal(entry.assetDetails.student.socket, 'RightHand')
  const coverPose = entry.assetDetails.student.firstPose
  assert.equal(entry.assetDetails.student.activeClip, 'combat_idle')
  assert.equal(coverPose.clip, 'combat_idle')
  assert.ok(coverPose.sample >= 0.099)
  assert.ok(coverPose.rightArmRadians > 0.1 && coverPose.leftArmRadians > 0.1, JSON.stringify(coverPose))
  assert.equal(entry.grassPlacement.checked, 60000)
  assert.equal(entry.grassPlacement.violations, 0)
  assert.ok(
    entry.grassPlacement.minimumMargin >= 0.6 &&
      entry.grassPlacement.minimumScale >= 0.449 &&
      entry.grassPlacement.maximumScale <= 1.351
  )
  const gpu = await page.evaluate(() => {
    const g = document.querySelector('canvas').getContext('webgl2')
    return g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
  })
  assert.deepEqual(await page.locator('.title-menu button span').allTextContents(), ['踏入山门', '自由演武', '断刃宗卷', '音画键位'])
  assert.ok(await page.locator('.title-identity h1 img').isVisible() && await page.locator('.title-seal').isVisible())
  if (entry.presentation.titleLoop) await page.waitForFunction(() => {
    const v = document.querySelector('.title-screen.has-loop video')
    return v && !v.paused && v.readyState >= 2 && v.currentTime > 1
  })
  await shot('01-斩渊断刃关-侧颜封面')
  await page.getByRole('button', { name: '点击踏入山门' }).click()
  await page.waitForFunction(() => {
    const film = document.querySelector('.pavo-film:not([hidden])')
    return (film?.querySelector('video')?.currentTime || Number(film?.querySelector('.paint-frame')?.dataset.elapsed)) > 1.2
  })
  const opening = await page.locator('.pavo-film').evaluate(el => {
    const frame = el.querySelector('.film-screen').getBoundingClientRect()
    return { slot: el.dataset.slot, track: el.dataset.track, ratio: frame.width / frame.height }
  })
  assert.equal(opening.slot, 'intro')
  assert.ok(Math.abs(opening.ratio - 2.35) < .01)
  const visibleLine = page.locator('.film-dialogue:visible')
  assert.equal(await visibleLine.locator('small').innerText(), '萧断岳')
  assert.equal(await visibleLine.locator('span').innerText(), '十年前，为师把一条腿留在了门外。')
  await shot('04-山门立威-有声动态画卷')
  await page.keyboard.press('Space')
  await page.waitForFunction(() => !window.__ZHANYUAN_DEBUG__.getState().cinematicVideo)
  await step(1, {})
  await verifyGrips('idle')
  await page.keyboard.press('F3')
  assert.ok(await page.locator('.probe').isVisible())
  await page.keyboard.press('F3')
  const roadStart = await page.evaluate(() => window.__ZHANYUAN_DEBUG__.exportReplayBundle())
  const roadStance = await page.evaluate(() => {
    const d = window.__ZHANYUAN_DEBUG__
    let s = d.getState()
    for (let frame = 0; frame < 360; frame++) {
      const foe = s.enemies[0], dx = foe.x - s.player.x, dz = foe.z - s.player.z
      const distance = Math.hypot(dx, dz)
      s = d.step(1, distance > 4.4 ? { x: dx / distance, z: dz / distance } : {})
      d.renderFrame()
      if (s.enemies[0].mode === 'windup' && s.enemies[0].age >= 5 && s.player.mode === 'idle' && !s.player.stride)
        return d.measureHeroCarry()
    }
  })
  assert.equal(roadStance?.clip, 'ready_idle')
  assert.ok(Math.abs(roadStance.ankles - .431) < .012 && roadStance.blade[2] > .94 &&
    Math.abs(Math.asin(roadStance.blade[1]) * 180 / Math.PI - 14) < 1)
  await shot('02-山腰古道-镇关铜傀对决')
  await page.evaluate(b => window.__ZHANYUAN_DEBUG__.loadReplayBundle(b), roadStart)
  await fight('patrol')
  const patrol = await state()
  assert.ok(patrol.enemies.length === 3 && patrol.enemies.every((a) => a.kind === 'sentinel'))
  await verifyGrips('铜傀起手', ['shade-0', 'shade-1', 'shade-2'])
  const checks = [await page.evaluate(() => window.__ZHANYUAN_DEBUG__.scanWalkableGrid())]
  const cut = await fight('cut')
  assert.ok(cut.contact?.skinned && cut.contact.sparks >= 24 && cut.contact.sparks <= 36, JSON.stringify(cut))
  assert.ok(
    Math.hypot(cut.contact.point[0] - cut.victim.x, cut.contact.point[2] - cut.victim.z) < 0.9,
    JSON.stringify(cut)
  )
  assert.ok(cut.victim.stop > 0)
  await verifyGrips('studentSlash')
  // Photograph the player's actual V cast, then resume the same duel at the contact frame.
  const cutReplay = await page.evaluate(() => window.__ZHANYUAN_DEBUG__.exportReplayBundle())
  assert.ok((await step(53, { ult: true })).effects.some((e) => e.type === 'sword_judgment'))
  await shot('03-斩渊刀交锋-墨弧锻火', 'spell', false)
  await page.evaluate((b) => window.__ZHANYUAN_DEBUG__.loadReplayBundle(b), cutReplay)
  await fight('interlude')
  await forge(1)
  await step(32)
  await shot('05-古篆消散-师父评刀')
  const first = await state()
  verifyTerrace(first)
  assert.equal(first.ai.law.arenaShrinkLightning, true)
  await page.getByRole('button', { name: '赴断桥之约' }).click()
  assert.equal((await state()).player.z, first.player.z)
  await fight('bridge')
  const liveBridge = await state()
  if (process.env.OBLIQUE_SHOT) {
    await page.evaluate(() => {
      const d = window.__ZHANYUAN_DEBUG__
      d.setCaptureResolution()
      d.setCameraPreset('auto')
      d.renderFrame()
    })
    await page.screenshot({ path: process.env.OBLIQUE_SHOT, type: 'jpeg', quality: 96 })
  }
  assert.deepEqual(liveBridge.ai.law, first.lastVerdict.law)
  assert.equal(liveBridge.arenaLimit, Math.max(5.45, 9.6 - liveBridge.stageTick * 0.0018))
  npc.nextBattle.bridge = {
    stageTick: liveBridge.stageTick,
    widthLimit: liveBridge.arenaLimit,
    shrink: liveBridge.ai.law.arenaShrinkLightning
  }
  await verifyGrips('bridgeDuel', ['elder', 'swift'])
  const bridgeReplay = await page.evaluate(() => window.__ZHANYUAN_DEBUG__.exportReplayBundle())
  await fight('forgedWave')
  await shot('06-断桥合击-镇岳与惊鸿', 'spell', true)
  await page.evaluate((b) => window.__ZHANYUAN_DEBUG__.loadReplayBundle(b), bridgeReplay)
  checks.push(await page.evaluate(() => window.__ZHANYUAN_DEBUG__.scanWalkableGrid(2)))
  await fight('salute')
  const stances = await page.evaluate(() => {
    const d = window.__ZHANYUAN_DEBUG__
    d.renderFrame()
    return d.measureBridgeStances()
  })
  assert.equal(Object.keys(stances).length, 2)
  const { elder, swift } = stances
  assert.ok(
    elder.knee < 0.12 && elder.otherKnee > elder.knee + 0.1 && elder.boot < 0.19 && elder.label,
    JSON.stringify(stances)
  )
  assert.ok(
    swift.knee < 0.12 &&
      swift.otherKnee > swift.knee + 0.1 &&
      Math.abs(swift.head - 1.05) < 0.18 &&
      swift.support !== elder.support &&
      swift.label,
    JSON.stringify(stances)
  )
  await step(149 - (await state()).sceneTick)
  assert.equal((await state()).phase, 'bridgeYield')
  await step(1)
  assert.equal((await state()).phase, 'interlude')
  await forge(2)
  await shot('07-同门嘱刀-双师兄让桥')
  const panelSubjects = await page.evaluate(() => window.__ZHANYUAN_DEBUG__.frameSubjects())
  for (const who of ['elder', 'swift']) {
    const subject = panelSubjects[who]
    assert.ok(
      subject.visible &&
        [subject.head, subject.root].every(([x, y]) => x > 0.01 && x < 0.53 && y > 0.05 && y < 0.99),
      JSON.stringify(subject)
    )
  }
  const second = await state()
  verifyTerrace(second)
  assert.ok(
    second.brothers?.saluted &&
      second.brothers.rewards &&
      second.enemies.every((e) => e.mode === 'yield' && e.hp === 0)
  )
  assert.ok(second.lastVerdict.brothers.elder && second.lastVerdict.brothers.swift)
  await page.getByRole('button', { name: '赴断刃之约' }).click()
  assert.equal((await state()).player.z, second.player.z)
  await fight('draw')
  await step(854)
  await page.evaluate(() => window.__ZHANYUAN_DEBUG__.renderFrame())
  assert.equal((await state()).assetDetails.master.activeClip, 'jump_attack')
  assert.equal((await state()).assetDetails.master.weapon, 'W03')
  await step(65)
  assert.equal((await state()).phase, 'battle')
  const windup = await fight('masterWindup')
  const tempo = second.lastVerdict.boss.aggressionTempo
  assert.ok(Math.abs(windup.ticks - (windup.feint ? 53 : 36) / tempo) < 0.000001)
  npc.nextBattle.master = {
    ...windup,
    tempo,
    intercept: (await state()).ai.boss.dashInterceptSide,
    comparedWithBaseTicks: windup.feint ? 53 : 36
  }
  await fight('masterCut')
  await verifyGrips('masterSlash')
  await fight('awaken')
  assert.equal((await state()).master.hp, (await state()).master.maxHp / 2)
  await step(48 - (await state()).master.age, {})
  await verifyGrips('stageThreeDuel')
  await shot('08-暴雨镇渊殿-断刃二式', 'duel', false)
  const bossClash = await fight('bossParry')
  await verifyGrips('rainParry')
  await fight('ending')
  await step(215)
  await page.evaluate(() => window.__ZHANYUAN_DEBUG__.renderFrame())
  const gateInMotion = (await state()).gateRig
  assert.ok(gateInMotion.hingeAngles[0] > 0 && gateInMotion.hingeAngles[0] < 55)
  assert.equal(gateInMotion.hingeAngles[0], -gateInMotion.hingeAngles[1])
  await step(138)
  // Wait for the foreground cloud bank's real lightning crest after the cast reaches the steps.
  const gateFlash = await page.evaluate(() => {
    const d = window.__ZHANYUAN_DEBUG__
    for (let i = 0; i < 85; i++) {
      d.renderFrame()
      const s = d.getState()
      if (s.gateRig.lightning[0] > 0.96)
        return { frame: s.frame, sceneTick: s.sceneTick, strength: s.gateRig.lightning }
      d.step(2, {})
    }
    return null
  })
  assert.ok(gateFlash)
  await shot('09-镇渊巨门-殿前三人送行', 'gate', false)
  const farewell = await page.evaluate(() => window.__ZHANYUAN_DEBUG__.frameSubjects())
  for (const who of ['student', 'master', 'elder', 'swift']) {
    assert.ok(
      farewell[who].visible && farewell[who].head.every((n) => n > 0 && n < 1),
      who + ' absent from gate shot'
    )
  }
  await step(242)
  await page.waitForFunction(
    () =>
      window.__ZHANYUAN_DEBUG__.getState().phase === 'victory' &&
      !!window.__ZHANYUAN_DEBUG__.getState().lastVerdict
  )
  const final = await state()
  assert.deepEqual(final.gateRig.models, ['P07', 'P08'])
  assert.equal(final.gateRig.leaves, 2)
  assert.ok(final.gateRig.heightMeters >= 18 && final.gateRig.heightMeters <= 22)
  assert.ok(final.gateRig.hingeAngles.every((n, i) => Math.abs(n - (i ? -55 : 55)) < 0.001))
  assert.equal(final.assetDetails.master.weapon, 'W02')
  assert.equal(final.gateOpen, 1)
  assert.equal(final.master.hp, 0)
  assert.equal(final.souls.length, 2)
  assert.equal(final.history.length, 3)
  assert.ok(final.gems > 0)
  assert.ok(final.effects.some((e) => e.type === 'releaseSeal'))
  assert.match(final.ai.title, /^[\u3400-\u9fff]{4}$/u)
  await shot('10-断刃关-出关诏书', 'gate')
  for (const scan of checks) {
    assert.equal(scan.stuckPoints, 0)
    assert.equal(scan.unreachableCells, 0)
  }
  const metrics = await page.evaluate(() => {
    const d = window.__ZHANYUAN_DEBUG__,
      b = d.exportReplayBundle(),
      s = d.getState(),
      r = d.loadReplayBundle(b)
    return {
      frames: s.frame,
      segments: b.actions.length,
      same:
        r.gateOpen === s.gateOpen &&
        r.player.x === s.player.x &&
        JSON.stringify(r.history) === JSON.stringify(s.history) &&
        r.pickupSerial === s.pickupSerial &&
        r.ai.title === s.ai.title
    }
  })
  assert.ok(metrics.same)
  const legacy = JSON.parse(await readFile(new URL('./fixtures/sample-replay.json', import.meta.url), 'utf8'))
  const restored = await page.evaluate((b) => window.__ZHANYUAN_DEBUG__.loadReplayBundle(b), legacy)
  assert.equal(restored.phase, 'victory')
  const mechanics = await verifyMechanics(page)
  const mountainCombat = await verifyMountainCombat(page)
  assert.deepEqual(errors, [])
  assert.deepEqual(external, [])
  assert.ok(oracles.length >= 5 && oracles.every((r) => r.status === 200))
  console.log(
    JSON.stringify(
      {
        gpu,
        coverPose,
        opening,
        gate: final.gateRig,
        gateInMotion,
        gateFlash,
        farewell,
        presentation: final.presentation,
        audioCounts,
        grips,
        terraces,
        brothers: { ...second.brothers, stances, panelSubjects, verdict: second.lastVerdict.brothers },
        wetStone,
        grassPlacement: entry.grassPlacement,
        grass: entry.grassInstances,
        checks,
        cut,
        bossClash,
        history: final.history,
        finalTitle: final.ai.title,
        flaskPickupsAndGems: final.pickupSerial,
        gems: final.gems,
        oracles,
        npc,
        metrics,
        legacyReplay: restored.phase,
        parry: mechanics.parry,
        mountainCombat,
        errors,
        external,
        photos: photos.sort()
      },
      null,
      2
    )
  )
} finally {
  await browser.close()
}
