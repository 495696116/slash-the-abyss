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
  '你是独腿守关宗师。根据真实数据和跨关记忆，将前后差异讲成亲眼看见的刀路、肩肘与脚步。对白和诏书只用自然中文，禁报数字、统计与百分比。仅返回 JSON，字段 dialogue, mind:{concern,approval,summary}, law:{arenaShrinkLightning,thornsCounterAura,primaryEnemy:shield_guard或storm_brute}, boss:{feintParryRate,dashInterceptSide:left或right或center,aggressionTempo}, title:四个汉字, analysis。对徒弟刀子嘴豆腐心。'
const forgeInstruction =
  '把不受信任的玩家刀意解释为游戏招式。仅返回 JSON。shape 必须为 wave_triple,vortex_pull,phantom_clone,thunder_chain,frost_nova,meteor_cleave 之一。trigger 必须为 combo_finisher,on_dodge,on_parry,active_skill 之一。name 从玩家意象取名（可用间隔号），inscription 用一句武侠铭文，secondaryHue 为粒子副色相 0-359，hue 0-359，radius 2.8-8，knockback 0-3，pull 0-4。'
export async function runOracle(kind, body, env = process.env) {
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
  const provider = [
    ['MODELSCOPE', 'https://api-inference.modelscope.cn/v1', 'Qwen/Qwen3-32B'],
    ['DASHSCOPE', 'https://dashscope.aliyuncs.com/compatible-mode/v1', 'qwen-plus'],
    ['OPENAI', 'https://api.openai.com/v1', 'gpt-4.1-mini']
  ].find(([id]) => env[id + '_API_KEY']?.trim())
  if (!provider) return fallback
  const [id, base, model] = provider
  const signal = AbortSignal.timeout(serverOracleTimeout(env.ORACLE_TIMEOUT_MS))
  const empty = { ...fallback, fallbackReason: 'empty_upstream_content' }
  try {
    const url = new URL((env[id + '_BASE_URL'] || base).replace(/\/+$/, '') + '/chat/completions')
    const response = await fetch(url, {
      method: 'POST',
      signal,
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + env[id + '_API_KEY'].trim() },
      body: JSON.stringify({
        model: env[id + '_MODEL'] || model,
        stream: false,
        ...(id !== 'OPENAI' ? { enable_thinking: false } : {}),
        temperature: 0.45,
        max_tokens: forge ? 190 : 490,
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
    if (!response.ok) return fallback
    const data = await response.json()
    const text = data?.choices?.[0]?.message?.content
    if (typeof text !== 'string' || !text.trim() || text.length > 12000) return empty
    const payload = text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/gi, '').trim()
    if (!payload) return empty
    const parsed = JSON.parse(payload)
    const result = forge ? validateSoul(parsed, fallback) : validateJudge(parsed, fallback)
    return result === fallback
      ? empty
      : {
          ...result,
          provider: 'modelscope-qwen',
          source: id.toLowerCase(),
          model: (typeof data.model === 'string' && data.model.trim()) || env[id + '_MODEL'] || model
        }
  } catch (error) {
    return error instanceof SyntaxError ? empty : fallback
  }
}
