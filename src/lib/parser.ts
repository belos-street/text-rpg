import { gameUpdateSchema, type ParsedGameUpdate } from './schema'
import type { Choice } from '@/types'

/**
 * 从 LLM 输出中提取 JSON 的三道闸：
 * 1. 提取（宽容）：优先代码围栏，其次字符串感知的平衡括号扫描
 * 2. 校验（严格）：zod 字段级容错，坏字段剔除而非整体拒绝
 * 3. 降级（可用）：解析失败时对流式半截 JSON 做叙述预览
 */

function extractBalancedJson(text: string): string | null {
  const start = text.indexOf('{')
  if (start === -1) return null
  let depth = 0
  let inString = false
  let escaped = false
  for (let i = start; i < text.length; i++) {
    const ch = text[i]
    if (inString) {
      if (escaped) {
        escaped = false
      } else if (ch === '\\') {
        escaped = true
      } else if (ch === '"') {
        inString = false
      }
      continue
    }
    if (ch === '"') {
      inString = true
    } else if (ch === '{') {
      depth++
    } else if (ch === '}') {
      depth--
      if (depth === 0) return text.slice(start, i + 1)
    }
  }
  return null
}

function extractJsonCandidate(text: string): string | null {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/)
  if (fence?.[1] && fence[1].includes('{')) {
    const fromFence = extractBalancedJson(fence[1])
    if (fromFence) return fromFence
  }
  return extractBalancedJson(text)
}

export function parseGameUpdate(text: string): ParsedGameUpdate | null {
  const candidate = extractJsonCandidate(text)
  if (!candidate) return null
  let raw: unknown
  try {
    raw = JSON.parse(candidate)
  } catch {
    return null
  }
  const result = gameUpdateSchema.safeParse(raw)
  if (!result.success) return null
  const data = result.data
  const hasSignal =
    data.narration !== '' ||
    data.choices.length > 0 ||
    data.stateChanges !== undefined ||
    data.affectionChanges !== undefined ||
    data.harmonyChange !== undefined
  return hasSignal ? data : null
}

/**
 * 叙述清洗：把模型偶发的非规范写法收口成项目约定的形式。
 * - 对白引号统一为「」（UI 只按「」渲染角色台词）
 * 只做无损替换，不删改内容，因此可以安全地用在落库前。
 */
export function normalizeNarration(narration: string): string {
  return narration
    .replace(/“([^“”]*)”/g, '「$1」')
    .replace(/"([^"]*)"/g, '「$1」')
    .trim()
}

/** 元评论/拒答：MoE 在没有 system 约束时会吐出这类开场，属于必须重试的坏输出 */
const META_COMMENT =
  /^(关于(这个|您|上述|刚才|关于)|很抱歉|抱歉|我无法|作为(一个)?(AI|人工智能))/

/**
 * 叙述质量体检：只返回问题描述供日志观察，不修改内容。
 * 模型会偶发"提前闭合 JSON 字符串"，导致叙述断在半句、选项却已完整，
 * 玩家看起来就是"选项和内容不相关"——留下信号才能判断发生频率。
 * 返回值非 null 时路由层会重掷一次。
 */
export function inspectNarration(narration: string): string | null {
  const text = narration.trim()
  if (text === '') return '叙述为空'
  if (META_COMMENT.test(text)) return '出现元评论/拒答'
  if (!/[。！？…”」』.!?"']$/.test(text)) return '叙述未以完整句子结尾'
  // 两个以上连续拉丁字母即视为英文残留（"A" 这类单字母不算）
  const english = text.match(/[A-Za-z]{2,}/g)
  if (english) {
    return `叙述混入英文（${[...new Set(english)].slice(0, 3).join('、')}）`
  }
  const bushi = text.match(/不是/g)?.length ?? 0
  const density = (bushi / Math.max(text.length, 1)) * 1000
  if (text.length >= 300 && bushi >= 3 && density > 8) {
    return `「不是」句式重复 ${bushi} 次（每千字 ${density.toFixed(1)}）`
  }
  return null
}

/**
 * 回合输出是否必须重掷：返回原因，null 表示合格。
 * 判据只覆盖"坏到玩家能看出来"的情形（空、截断、元评论、英文回流、选项不足），
 * 「不是」这类风格问题只记日志不重掷，否则会陷入无限重试。
 */
export function inspectTurnOutput(
  parsed: ParsedGameUpdate | null,
  raw: string
): string | null {
  if (!parsed) return raw.trim() ? '结构化解析失败' : '输出为空'
  const issue = inspectNarration(parsed.narration)
  if (issue && issue.startsWith('「不是」')) return null
  if (issue) return issue
  if (parsed.choices.length < 2) {
    return `选项不足（${parsed.choices.length} 个）`
  }
  return null
}

function unescapeJsonFragment(fragment: string): string {
  let out = ''
  for (let i = 0; i < fragment.length; i++) {
    const ch = fragment[i]
    if (ch === '\\') {
      // 转义符落在 chunk 边界上：先不输出，等下一个字符到了再解释，
      // 否则预览会多出一个反斜杠、下一帧又消失，触发无谓的整段重绘
      if (i + 1 >= fragment.length) break
      const next = fragment[i + 1]
      if (next === 'n') out += '\n'
      else if (next === 't') out += '\t'
      else out += next
      i++
      continue
    }
    if (ch === '"') break
    out += ch
  }
  return out
}

/** 流式半截 JSON 的叙述预览：解析未完成时也能渐进显示 */
export function narrationPreview(text: string): string {
  const match = text.match(/"narration"\s*:\s*"([\s\S]*)/)
  if (match) return unescapeJsonFragment(match[1])
  // 看起来是未完成的游戏 JSON（narration 键还没流到）——返回空串让"思考中"指示器继续显示，
  // 避免把原始 JSON 前缀泄漏给玩家
  if (text.trimStart().startsWith('{')) return ''
  const cleaned = text
    .replace(/```json[\s\S]*?```/g, '')
    .replace(/```[\s\S]*?```/g, '')
    .trim()
  return cleaned || text
}

export function extractNarration(text: string): string {
  const parsed = parseGameUpdate(text)
  if (parsed && parsed.narration !== '') return parsed.narration
  return narrationPreview(text)
}

export function extractChoices(text: string): Choice[] {
  return parseGameUpdate(text)?.choices ?? []
}
