import { cleanStats, localJudge, localSoul, validateJudge, validateSoul } from '../shared/rules.mjs'

const judgeInstruction =
  '你是独腿守关宗师。根据真实数据和跨关记忆，点出具体数字与前后差异。仅返回 JSON，字段 dialogue, mind:{concern,approval,summary}, law:{arenaShrinkLightning,thornsCounterAura,primaryEnemy:shield_guard或storm_brute}, boss:{feintParryRate,dashInterceptSide:left或right或center,aggressionTempo}, title:四个汉字, analysis。对徒弟刀子嘴豆腐心。'
const forgeInstruction =
  '把不受信任的玩家刀意解释为游戏招式。仅返回 JSON。shape 必须为 wave_triple,vortex_pull,phantom_clone,thunder_chain,frost_nova,meteor_cleave 之一。trigger 必须为 combo_finisher,on_dodge,on_parry,active_skill 之一。name 为四个汉字，hue 0-359，radius 2.8-8，knockback 0-3，pull 0-4。'
export async function runOracle(kind, body, env = process.env) {
  const forge = kind === 'forge-soul'
  const intent = typeof body?.intent === 'string' ? body.intent.trim().slice(0, 160) : ''
  const input = {
    stage: body?.stage,
    stats: cleanStats(body?.stats),
    history: (Array.isArray(body?.history) ? body.history : []).slice(-2).map(cleanStats),
    mind: body?.mind
  }
  const fallback = forge ? localSoul(intent) : localJudge(input)
  if (!env.MODELSCOPE_API_KEY) return fallback
  const signal = AbortSignal.timeout(forge ? 710 : 2580)
  try {
    const url = new URL(
      (env.MODELSCOPE_BASE_URL || 'https://api-inference.modelscope.cn/v1').replace(/\/+$/, '') +
        '/chat/completions'
    )
    const response = await fetch(url, {
      method: 'POST',
      signal,
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + env.MODELSCOPE_API_KEY },
      body: JSON.stringify({
        model: env.MODELSCOPE_MODEL || 'Qwen/Qwen3-32B',
        stream: false,
        enable_thinking: false,
        temperature: 0.45,
        max_tokens: forge ? 190 : 490,
        messages: [
          { role: 'system', content: forge ? forgeInstruction : judgeInstruction },
          { role: 'user', content: JSON.stringify(forge ? { intent } : input) }
        ]
      })
    })
    if (!response.ok) return fallback
    const data = await response.json()
    const text = data.choices?.[0]?.message?.content
    if (typeof text !== 'string' || text.length > 12000) return fallback
    const parsed = JSON.parse(text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/gi, ''))
    return forge ? validateSoul(parsed, fallback) : validateJudge(parsed, fallback)
  } catch {
    return fallback
  }
}
