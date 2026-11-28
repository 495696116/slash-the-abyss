import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { randomUUID } from 'node:crypto'
import { localJudge, localSoul, validateSoul, blankStats } from '../shared/rules.mjs'
import { runOracle } from '../server/api.mjs'

test('six intentions produce distinct bounded skills and four-character names', () => {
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
  for (const s of souls) assert.match(s.name, /^[\u3400-\u9fff]{4}$/u)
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
    MODELSCOPE_API_KEY: randomUUID(),
    MODELSCOPE_BASE_URL: 'http://127.0.0.1:' + server.address().port + '/v1'
  }
  try {
    const soul = await runOracle('forge-soul', { intent }, env)
    assert.equal(soul.source, 'modelscope')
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
