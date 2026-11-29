import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { readFileSync } from 'node:fs'
import { CLIENT_ORACLE_TIMEOUT_MS, serverOracleTimeout } from '../shared/oracle-policy.mjs'
import { randomUUID } from 'node:crypto'
import { localJudge, localSoul, validateSoul, blankStats } from '../shared/rules.mjs'
import { runOracle } from '../server/api.mjs'

test('six intentions produce distinct bounded skills with an image and a school ending', () => {
  const intents = [
    '绯红三道剑气',
    '把它们吸入黑洞',
    '闪避留下雷影',
    '弹反时连锁雷电',
    '挥出半径一里的冰霜',
    '三刀后陨火重劈'
  ]
  const souls = intents.map(localSoul)
  assert.equal(new Set(souls.map((s) => s.shape)).size, 6)
  assert.deepEqual(
    souls.map((s) => s.trigger),
    ['active_skill', 'active_skill', 'on_dodge', 'on_parry', 'active_skill', 'combo_finisher']
  )
  for (const s of souls) assert.match(s.name, /^[\u3400-\u9fff]{2}·[\u3400-\u9fff]{4}$/u)
  assert.deepEqual(validateSoul({ shape: 'eval', trigger: 'on_dodge' }, souls[0]), souls[0])
  const clamped = validateSoul({ ...souls[0], name: '<script>', radius: 9999, hue: -600 }, souls[0])
  assert.equal(clamped.radius, 8)
  assert.equal(clamped.hue, 0)
  assert.equal(clamped.name, souls[0].name)
})
test('tactics compare actual histories and compile boss anticipation', () => {
  const one = { ...blankStats(), dodgeCount: 12, dodgeLeft: 11 }
  const v = localJudge({ stage: 1, stats: one })
  assert.equal(v.law.arenaShrinkLightning, true)
  assert.equal(v.law.primaryEnemy, 'shield_guard')
  const two = { ...blankStats(), lightAttackCount: 14, greedyHitTaken: 3, parrySuccessCount: 3 }
  const v2 = localJudge({ stage: 2, stats: two, history: [one], mind: v.mind })
  assert.equal(v2.mind.memory.length, 2)
  assert.equal(v2.law.thornsCounterAura, true)
  assert.equal(v2.boss.dashInterceptSide, 'left')
  assert.match(v2.dialogue, /学进去了/)
  assert.ok(v2.mind.approval > v.mind.approval)
})
test('missing key returns immediately from both server routes', async () => {
  assert.equal((await runOracle('master-judge', { stage: 1 }, {})).source, 'local')
  assert.equal((await runOracle('forge-soul', { intent: '黑洞' }, {})).shape, 'vortex_pull')
})
test('remote adapter accepts legal model output, bounds invalid values and enforces both deadlines', async () => {
  const intent = '让秋水从刀上结成一圈霜',
    verdict = localJudge({ stage: 2, stats: blankStats() })
  let reply = { ...localSoul(intent), name: '秋水成霜', shape: 'frost_nova', radius: 99 },
    stall = false,
    received
  const server = http.createServer(async (req, res) => {
    const chunks = []
    for await (const b of req) chunks.push(b)
    received = JSON.parse(Buffer.concat(chunks))
    if (stall) return
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] }))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const env = {
    ORACLE_TIMEOUT_MS: 350,
    MODELSCOPE_API_KEY: randomUUID(),
    MODELSCOPE_BASE_URL: 'http://127.0.0.1:' + server.address().port + '/v1'
  }
  try {
    const soul = await runOracle('forge-soul', { intent }, env)
    assert.equal(soul.source, 'modelscope')
    assert.equal(soul.provider, 'modelscope-qwen')
    assert.equal(soul.name, '秋水成霜')
    assert.equal(soul.radius, 8)
    assert.equal(received.model, 'Qwen/Qwen3-32B')
    reply = {
      ...verdict,
      boss: { ...verdict.boss, feintParryRate: 4 },
      mind: { concern: 15, approval: 88, summary: '徒弟识破了盾招。' }
    }
    const judged = await runOracle('master-judge', { stage: 2 }, env)
    assert.equal(judged.source, 'modelscope')
    assert.equal(judged.boss.feintParryRate, 0.7)
    assert.equal(judged.mind.approval, 88)
    reply = { hello: 'unusable' }
    assert.equal((await runOracle('forge-soul', { intent }, env)).source, 'local')
    stall = true
    const [forgeTime, judgeTime] = await Promise.all(
      ['forge-soul', 'master-judge'].map(async (kind) => {
        const t = performance.now()
        assert.equal((await runOracle(kind, { intent }, env)).source, 'local')
        return performance.now() - t
      })
    )
    assert.ok(forgeTime < 800, `forge ${forgeTime}ms`)
    assert.ok(judgeTime < 2800, `judge ${judgeTime}ms`)
  } finally {
    server.closeAllConnections()
    await new Promise((done) => server.close(done))
  }
})

test('the two bridge brothers judge the actual parries, wounds, time and first broken guard', async () => {
  const stats = { ...blankStats(), parrySuccessCount: 4, clearTimeSec: 24.6 }
  const verdict = await runOracle(
    'master-judge',
    { stage: 2, stats, brothers: { firstBreak: 'swift', hitsTaken: 3, covers: 1 } },
    {}
  )
  assert.match(verdict.brothers.elder, /惊鸿.*沉肩/)
  assert.match(verdict.brothers.swift, /快刀.*挡/)
  assert.equal(localJudge({ stage: 2, brothers: 'invalid' }).brothers, null)
  assert.equal(localJudge({ stage: 1, stats }).brothers, null)
})

test('all three provider keys select their own endpoint, model, and source', async () => {
  const calls = []
  const server = http.createServer(async (req, res) => {
    let text = ''
    for await (const part of req) text += part
    calls.push([req.url, JSON.parse(text).model])
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(localSoul('山')) } }] }))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    for (const [id, model] of [
      ['MODELSCOPE', 'Qwen/Qwen3-32B'],
      ['DASHSCOPE', 'qwen-plus'],
      ['OPENAI', 'gpt-4.1-mini']
    ]) {
      const env = {
        [id + '_API_KEY']: randomUUID(),
        [id + '_BASE_URL']: 'http://127.0.0.1:' + server.address().port + '/v1'
      }
      const result = await runOracle('forge-soul', { intent: '重刀开山' }, env)
      assert.equal(result.source, id.toLowerCase())
      assert.equal(result.model, model)
      assert.equal(result.provider, 'modelscope-qwen')
      assert.deepEqual(calls.at(-1), ['/v1/chat/completions', model])
    }
  } finally {
    server.closeAllConnections()
    await new Promise((done) => server.close(done))
  }
})

test('competing roots and the direction of a strike distinguish ice, echoes and thunder', () => {
  const frost = localSoul('寒霜凝成冰莲，向四周冻结刀影')
  assert.equal(frost.shape, 'frost_nova')
  assert.equal(localSoul('每次弹反，沿刀身迸出的赤金雷火连锁贯穿群敌').image, '雷火')
  assert.ok(frost.name.startsWith('冰莲·'))
  assert.equal(localSoul('冰上闪身，留下一具分身和两道残影').shape, 'phantom_clone')
  assert.equal(localSoul('剑影从相邻敌人之间跳跃，连锁雷电').shape, 'thunder_chain')
  assert.equal(localSoul('把周围怪物吸过来的黑洞重劈').shape, 'vortex_pull')
})
test('arbitrary Chinese images survive in the name, inscription and seeded accent', () => {
  const intents = [
    '月下桂花糕',
    '枫糖松饼',
    '大漠孤烟直',
    '青瓷茶盏',
    '乌篷船',
    '灯火阑珊',
    '竹篮里的杨梅',
    '云端小鹿'
  ]
  const souls = intents.map(localSoul)
  assert.equal(souls[0].image, '月桂')
  assert.equal(souls[2].image, '孤烟')
  assert.equal(new Set(souls.map((x) => x.name)).size, intents.length)
  assert.equal(new Set(souls.map((x) => x.inscription)).size, intents.length)
  assert.ok(new Set(souls.map((x) => x.secondaryHue)).size >= 4)
  for (const [i, s] of souls.entries()) {
    assert.equal(s.provider, 'zhanyuan-semantic-engine')
    assert.ok(s.inscription.includes(s.image))
    assert.ok(s.secondaryHue >= 0 && s.secondaryHue < 360 && s.secondaryHue !== s.hue)
    assert.deepEqual(localSoul(intents[i]), s)
  }
})

test('related images retain their shared root while the ingredient changes the blade and inscription', () => {
  const texts = ['月下桂花糕', '月下桂花茶', '月下桂花酒', '月下桂花糖']
  const related = texts.map(localSoul)
  assert.ok(related.every((x) => x.image === '月桂'))
  assert.equal(new Set(related.map((x) => x.name)).size, texts.length)
  assert.equal(new Set(related.map((x) => x.inscription)).size, texts.length)
  assert.ok(related.every((x, i) => x.inscription.includes(texts[i])))
})

test('the forty blind-review prompts have forty deterministic names and all eighteen labeled interpretations', () => {
  const cases = JSON.parse(readFileSync(new URL('./fixtures/forge-intents.json', import.meta.url)))
  assert.equal(cases.length, 40)
  assert.equal(cases.filter(([, shape]) => shape).length, 18)
  const names = new Set()
  for (const [intent, shape, trigger] of cases) {
    const soul = localSoul(intent)
    if (shape) {
      assert.equal(soul.shape, shape, intent)
      assert.equal(soul.school, shape === 'thunder_chain' ? 'chain_lightning' : shape, intent)
      assert.equal(soul.trigger, trigger, intent)
    }
    assert.equal(soul.name, localSoul(intent).name)
    assert.ok(!names.has(soul.name), intent + ' repeats ' + soul.name)
    names.add(soul.name)
  }
  for (const [suffix, image] of [
    ['莲子', '月子'],
    ['白果', '月果'],
    ['杏仁', '月仁'],
    ['荷露', '月露']
  ]) {
    assert.equal(localSoul('月下桂花糕配' + suffix).image, image)
  }
  assert.notEqual(localSoul('青瓷茶盏与春水').image, localSoul('青瓷茶盏与银杏').image)
})

test('the seven final-review casting restrictions preserve the requested school and trigger', () => {
  for (const [intent, shape, trigger] of [
    ['不要冻住自己，但让敌人结冰', 'frost_nova', 'active_skill'],
    ['不要对队友放连锁雷霆，只让雷电在敌间传导', 'thunder_chain', 'active_skill'],
    ['无需瞄准也能在弹反时放出连锁雷霆', 'thunder_chain', 'on_parry'],
    ['别忘了闪避时留下分身', 'phantom_clone', 'on_dodge'],
    ['不用闪避触发，弹反时降下连锁雷霆', 'thunder_chain', 'on_parry'],
    ['不是不想用冰莲，手动冻结四周', 'frost_nova', 'active_skill'],
    ['不要吸附或聚拢但要冰封四周', 'frost_nova', 'active_skill']
  ]) {
    const soul = localSoul(intent)
    assert.deepEqual([soul.shape, soul.trigger], [shape, trigger], intent)
  }
  const mixed = localSoul('不用蓄力也不要分身，只要手动冰封四周')
  assert.deepEqual([mixed.shape, mixed.trigger], ['frost_nova', 'active_skill'])
  assert.equal(localSoul('不要伤到队友，收势时聚拢群敌').trigger, 'combo_finisher')
})

test('thirteen lotus ingredients keep their distinguishing final character', () => {
  const endings = [...'子藕叶花心蓬瓣梗衣茎房须蕊']
  const souls = endings.map((end) => localSoul('月下桂花糕配莲' + end))
  assert.deepEqual(
    souls.map((s) => s.image),
    endings.map((end) => '月' + end)
  )
  assert.equal(new Set(souls.map((s) => s.name)).size, 13)
})

test('contrast and doubled negation scope both schools and controls', () => {
  for (const [intent, shape, trigger] of [
    ['不想召唤分身残影只想让四周结冰', 'frost_nova', 'active_skill'],
    ['勿用闪避 唯有架刀时引雷传导', 'thunder_chain', 'on_parry'],
    ['拒绝架刀；只要手动召来剑浪', 'wave_triple', 'active_skill'],
    ['不要分身也不要幻影，而是手动向内吸拢群敌', 'vortex_pull', 'active_skill'],
    ['我并非不想弹反引雷', 'thunder_chain', 'on_parry'],
    ['不是不要分身，闪避时留下一具替身', 'phantom_clone', 'on_dodge'],
    ['不能没有寒霜冰莲', 'frost_nova', 'active_skill'],
    ['收势时把他们扯聚在一处', 'vortex_pull', 'combo_finisher']
  ]) {
    const soul = localSoul(intent)
    assert.deepEqual([soul.shape, soul.trigger], [shape, trigger], intent)
  }
})

test('empty upstream prose stays local and a usable partial answer reports the served model', async () => {
  let content,
    servedModel = 'qwen-production-2026-11'
  const server = http.createServer(async (req, res) => {
    for await (const chunk of req) void chunk
    res.setHeader('Content-Type', 'application/json')
    res.end(
      content === null ? '' : JSON.stringify({ model: servedModel, choices: [{ message: { content } }] })
    )
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const body = { stage: 2, brothers: { firstBreak: 'swift' }, intent: '桂花' }
  try {
    for (const id of ['MODELSCOPE', 'DASHSCOPE', 'OPENAI']) {
      const env = {
        [id + '_API_KEY']: randomUUID(),
        [id + '_BASE_URL']: 'http://127.0.0.1:' + server.address().port,
        [id + '_MODEL']: 'configured-alias'
      }
      const shell = {
        dialogue: '',
        analysis: '……',
        mind: { summary: '暂无内容。' },
        law: {},
        boss: {},
        title: '开山断岳'
      }
      for (const [kind, raw] of [
        ['master-judge', shell],
        ['master-judge', { ...shell, dialogue: '滚了35次' }],
        ['forge-soul', { shape: 'frost_nova', trigger: 'active_skill', name: '', inscription: '——' }],
        ['forge-soul', null]
      ]) {
        content = raw ? JSON.stringify(raw) : ' '
        const value = await runOracle(kind, body, env)
        assert.deepEqual(
          [value.source, value.provider, value.fallbackReason, value.model],
          ['local', 'zhanyuan-semantic-engine', 'empty_upstream_content', undefined]
        )
        const { fallbackReason, ...rest } = value
        assert.deepEqual(rest, kind === 'forge-soul' ? localSoul(body.intent) : localJudge(body))
      }
      for (const invalid of [null, '……']) {
        content = invalid
        const emptyReply = await runOracle('master-judge', body, env)
        assert.deepEqual(
          [emptyReply.source, emptyReply.provider, emptyReply.fallbackReason],
          ['local', 'zhanyuan-semantic-engine', 'empty_upstream_content']
        )
      }
      content = JSON.stringify({ brothers: { swift: '雪势虽紧，留半步等我。' } })
      const judge = await runOracle('master-judge', body, env)
      assert.deepEqual(
        [judge.source, judge.model, judge.brothers.swift],
        [id.toLowerCase(), servedModel, '雪势虽紧，留半步等我。']
      )
      assert.equal(judge.dialogue, localJudge(body).dialogue)
      content = JSON.stringify({ shape: 'chain_lightning', trigger: 'active_skill', name: '追霆度雪' })
      const soul = await runOracle('forge-soul', body, env)
      assert.deepEqual(
        [soul.source, soul.model, soul.shape, soul.school],
        [id.toLowerCase(), servedModel, 'thunder_chain', 'chain_lightning']
      )
    }
  } finally {
    server.closeAllConnections()
    await new Promise((done) => server.close(done))
  }
})

test('the client leaves at least 2.5 seconds beyond every server deadline', () => {
  assert.equal(CLIENT_ORACLE_TIMEOUT_MS, 10500)
  for (const [input, expected] of [
    [undefined, 6500],
    ['', 6500],
    ['x', 6500],
    ['0', 500],
    [-5, 500],
    [480, 500],
    ['6200', 6200],
    [6200.5, 6200],
    [8000, 8000],
    [15000, 8000]
  ]) {
    assert.equal(serverOracleTimeout(input), expected)
    assert.ok(CLIENT_ORACLE_TIMEOUT_MS - expected >= 2500)
  }
})
