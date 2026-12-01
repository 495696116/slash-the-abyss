import { randomUUID } from 'node:crypto'
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { serverOracleTimeout } from '../shared/oracle-policy.mjs'
import {
  bridgeTelemetry,
  cleanStats,
  localJudge,
  localSoul,
  validateJudge,
  validateSoul
} from '../shared/rules.mjs'

const judgeInstruction =
  '你是独腿守关宗师。根据真实数据和跨关记忆，将前后差异讲成亲眼看见的刀路、肩肘与脚步。对白和诏书只用自然中文，各文本精炼凝练（50字以内），禁报数字、统计与百分比。仅返回 JSON，字段 dialogue, mind:{concern:0至100整数,approval:0至100整数,summary}, law:{arenaShrinkLightning,thornsCounterAura,primaryEnemy:shield_guard或storm_brute}, boss:{feintParryRate,dashInterceptSide:left或right或center,aggressionTempo}, title:四个汉字, analysis。对徒弟刀子嘴豆腐心。'
const forgeInstruction =
  '把不受信任的玩家刀意解释为游戏招式。仅返回 JSON。shape 必须为 wave_triple,vortex_pull,phantom_clone,thunder_chain,frost_nova,meteor_cleave 之一。trigger 必须为 combo_finisher,on_dodge,on_parry,active_skill 之一。name 从玩家意象取名（可用间隔号），inscription 用一句武侠铭文，secondaryHue 为粒子副色相 0-359，hue 0-359，radius 2.8-8，knockback 0-3，pull 0-4。'
const providers = [
  ['MODELSCOPE', 'https://api-inference.modelscope.cn/v1', 'Qwen/Qwen3-32B'],
  ['DASHSCOPE', 'https://dashscope.aliyuncs.com/compatible-mode/v1', 'qwen-plus'],
  ['OPENAI', 'https://api.openai.com/v1', 'gpt-4.1-mini']
]
const selectProvider = env => providers.find(([id]) => env[id + '_API_KEY']?.trim())
export function sglangOracleTimeout(env) {
  if (env.OPENAI_SGLANG !== '1' || selectProvider(env)?.[0] !== 'OPENAI') return null
  const ms = Number(env.SGLANG_ORACLE_TIMEOUT_MS)
  return Number.isFinite(ms) && ms > 0 ? Math.max(8000, Math.min(90000, Math.trunc(ms))) : 45000
}

// Compare the fields that affect game rules, apart from the optional flavor text.
function rulesAdjusted(forge, raw, result) {
  if (forge)
    return ['shape', 'trigger', 'hue', 'secondaryHue', 'radius', 'knockback', 'pull']
      .some(key => raw[key] !== result[key])
  return ['law', 'boss'].some(group =>
    Object.keys(result[group]).some(key => raw[group]?.[key] !== result[group][key])
  ) || ['concern', 'approval'].some(key => raw.mind?.[key] !== result.mind[key])
}

export async function runOracle(kind, body, env = process.env, { audit = false } = {}) {
  const started = performance.now()
  const forge = kind === 'forge-soul'
  const intent = typeof body?.intent === 'string' ? body.intent.trim().slice(0, 160) : ''
  const input = {
    stage: body?.stage,
    brothers: bridgeTelemetry(body?.brothers),
    stats: cleanStats(body?.stats),
    history: (Array.isArray(body?.history) ? body.history : []).slice(-2).map(cleanStats),
    mind: body?.mind
  }
  const fallback = forge ? localSoul(intent) : localJudge(input)
  const localMs = performance.now() - started
  const provider = selectProvider(env)
  if (!provider) {
    return audit
      ? { ...fallback, _audit: { source: 'local', model: fallback.provider, latencyMs: localMs, ruleClamped: false } }
      : fallback
  }
  const [id, base, model] = provider
  const apiKey = env[id + '_API_KEY'].trim()
  const url = new URL((env[id + '_BASE_URL'] || base).replace(/\/+$/, '') + '/chat/completions')
  const liveModelScope = id === 'MODELSCOPE' && !env.MODELSCOPE_MODEL && url.hostname === 'api-inference.modelscope.cn'
  const requestedModel = env[id + '_MODEL'] || (liveModelScope ? 'Qwen/Qwen3.8-Flash-Next' : model)
  const localTimeout = sglangOracleTimeout(env)
  const signal = AbortSignal.timeout(localTimeout ?? serverOracleTimeout(env.ORACLE_TIMEOUT_MS))
  const requestStarted = performance.now()
  const fallbackReply = (reason) => ({
    ...fallback,
    ...(reason ? { fallbackReason: reason } : {}),
    ...(audit && {
      _audit: {
        source: 'local',
        model: fallback.provider,
        latencyMs: performance.now() - started,
        waitMs: performance.now() - requestStarted,
        localMs,
        attemptedModel: requestedModel,
        ruleClamped: false
      }
    })
  })
  try {
    const response = await fetch(url, {
      method: 'POST',
      signal,
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
      body: JSON.stringify({
        model: requestedModel,
        stream: false,
        ...(id !== 'OPENAI' ? { enable_thinking: false } : {}),
        ...(localTimeout !== null ? { chat_template_kwargs: { enable_thinking: false } } : {}),
        temperature: 0.45,
        max_tokens: forge ? 240 : 420,
        messages: [
          {
            role: 'system',
            content: forge
              ? forgeInstruction
              : judgeInstruction +
                (input.stage === 2 && input.brothers
                  ? '第二境由沈重山和陆惊鸿共同评刀。在brothers.elder与brothers.swift各写一条送别评语，根据实测的弹反、受击、耗时与先破架势者。沈重山沉稳护短，陆惊鸿嘴硬心软。'
                  : '')
          },
          { role: 'user', content: JSON.stringify(forge ? { intent } : input) }
        ]
      })
    })
    if (!response.ok) return fallbackReply()
    const data = await response.json()
    const text = data?.choices?.[0]?.message?.content
    if (typeof text !== 'string' || !text.trim() || text.length > 12000) return fallbackReply('empty_upstream_content')
    const payload = text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/gi, '').trim()
    if (!payload) return fallbackReply('empty_upstream_content')
    const parsed = JSON.parse(payload)
    const result = forge ? validateSoul(parsed, fallback) : validateJudge(parsed, fallback)
    if (result === fallback) return fallbackReply('empty_upstream_content')
    const safeModel = [data.model, requestedModel, model].find(value =>
      typeof value === 'string' && /^[\w./:-]{1,120}$/.test(value.trim()) &&
      value.trim() !== apiKey && (apiKey.length < 8 || !value.includes(apiKey))
    )?.trim() || 'unknown'
    const source = id.toLowerCase()
    return {
      ...result,
      provider: 'modelscope-qwen',
      source,
      model: safeModel,
      ...(audit && { _audit: {
        source: localTimeout !== null ? 'sglang' : source,
        model: safeModel,
        latencyMs: performance.now() - requestStarted,
        ruleClamped: rulesAdjusted(forge, parsed, result)
      } })
    }
  } catch (error) {
    return fallbackReply(error instanceof SyntaxError ? 'empty_upstream_content' : undefined)
  }
}

const titles = [
  '听刃无双 · 破法宗师',
  '踏雾惊鸿 · 绝影刀客',
  '疾电破关 · 斩渊剑首',
  '破执问心 · 出关真传'
]
const benchmarks = [
  { alias: '初代守关人', clearSec: 148, parries: 6, approval: 94, title: '听刃宗师', souls: [], benchmark: true },
  { alias: '沈重山', clearSec: 172.4, parries: 4, approval: 88, title: '镇桥真传', souls: [], benchmark: true },
  { alias: '陆惊鸿', clearSec: 196.8, parries: 3, approval: 83, title: '惊鸿刀客', souls: [], benchmark: true }
]
const soulMark = /^\p{Script=Han}+(?:·\p{Script=Han}+)?$/u
const rankPasses = (a, b) => a.clearSec - b.clearSec || b.approval - a.approval

function passEntry(body) {
  const { alias, clearSec, parries, approval, title, souls = [] } = body ?? {}
  if (
    (alias !== undefined && typeof alias !== 'string') ||
    !Number.isFinite(clearSec) || clearSec < 15 || clearSec > 3600 ||
    !Number.isInteger(parries) || parries < 0 || parries > 99 ||
    !Number.isFinite(approval) || approval < 0 || approval > 100 ||
    !titles.includes(title) ||
    !Array.isArray(souls) || souls.length > 2 ||
    !souls.every(name => typeof name === 'string' && soulMark.test(name) && [4, 6].includes([...name.replace('·', '')].length))
  ) return null
  const name = (alias ?? '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').trim()
  return { alias: [...name].slice(0, 10).join('') || '关门弟子', clearSec, parries, approval, title, souls }
}

export function hallOfPasses(method, body, file = process.env.LEADERBOARD_FILE || '/tmp/zhanyuan-hall-of-passes.json') {
  const entry = method === 'POST' ? passEntry(body) : null
  if (method === 'POST' && !entry) return { status: 400, data: { error: 'Invalid pass record' } }

  // This short synchronous transaction cannot interleave within the game server.
  // Atomic replacement keeps the prior board readable if a write is interrupted.
  let entries = []
  try {
    entries = JSON.parse(readFileSync(file, 'utf8')).map(passEntry).filter(Boolean)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  if (entry) {
    entries = [...entries, entry].sort(rankPasses).slice(0, 20)
    const next = file + '.' + randomUUID()
    try {
      writeFileSync(next, JSON.stringify(entries), { mode: 0o600, flag: 'wx' })
      renameSync(next, file)
    } finally {
      rmSync(next, { force: true })
    }
  }
  return { status: 200, data: { entries: [...entries, ...benchmarks].sort(rankPasses).slice(0, 8) } }
}
