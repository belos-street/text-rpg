import { z } from 'zod'
import type { ActionTone } from '@/types'

/**
 * LLM 输出的 game_update 校验层。
 * 策略：字段级容错（coerce + catch），坏字段剔除而非整体拒绝，
 * 保证 route 层拿到的数据类型安全。
 */

// z.coerce.string() 会把 undefined 变成 "undefined"，因此缺失字段先归一为 fallback
const coerceString = (fallback: string) =>
  z.preprocess(
    (v) => (v === undefined || v === null ? fallback : v),
    z.coerce.string().catch(fallback)
  )

const ACTION_TONES = ['act', 'care', 'heart', 'probe'] as const

const choiceSchema = z.object({
  id: coerceString(''),
  text: coerceString(''),
  tone: z.enum(ACTION_TONES).catch('act')
})

/** 模型偶尔会把"自由输入"这类占位符当成选项，玩家点了等于没选 */
const PLACEHOLDER_CHOICE =
  /^(自由输入|自由行动|自由发挥|继续|其他|自定义|输入你?的?(行动|选项)?)$/

/** 归一化用于相似度比较：去掉引号、空白与标点，只保留语义骨架 */
function normalizeChoiceText(text: string): string {
  return text
    .replace(/[「」『』“”"'《》【】]/g, '')
    .replace(/[\s，,。.！!？?、；;：:…—\-~·]/g, '')
}

/** 字符二元组 Jaccard 相似度：识别"换个说法重复同一件事"的选项 */
function isSimilarChoice(a: string, b: string): boolean {
  if (!a || !b) return false
  if (a === b) return true
  if (a.includes(b) || b.includes(a)) {
    return Math.min(a.length, b.length) / Math.max(a.length, b.length) > 0.6
  }
  const grams = (s: string) => {
    const set = new Set<string>()
    for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2))
    return set
  }
  const ga = grams(a)
  const gb = grams(b)
  if (ga.size === 0 || gb.size === 0) return false
  let inter = 0
  for (const g of ga) if (gb.has(g)) inter++
  return inter / (ga.size + gb.size - inter) > 0.7
}

/**
 * 选项归一化（不丢数据的前提下做加法约束）：
 * 去掉空文本与占位符、合并同义改写、截断到 4 个、重排 ID 为 A-D。
 * 合法性下限（至少 2 个）由 JSON Schema 语法层保证，这里只做清洗。
 */
export function normalizeChoices(
  items: { id: string; text: string; tone: ActionTone }[]
): { id: string; text: string; tone: ActionTone }[] {
  const out: { id: string; text: string; tone: ActionTone }[] = []
  for (const item of items) {
    const text = item.text.trim()
    if (text.length < 2) continue
    if (PLACEHOLDER_CHOICE.test(normalizeChoiceText(text))) continue
    const key = normalizeChoiceText(text)
    if (out.some((c) => isSimilarChoice(normalizeChoiceText(c.text), key))) {
      continue
    }
    out.push({
      id: String.fromCharCode(65 + out.length),
      text,
      tone: item.tone
    })
    if (out.length === 4) break
  }
  return out
}

const stateChangesSchema = z
  .object({
    hp: z.coerce.number().optional().catch(undefined),
    mp: z.coerce.number().optional().catch(undefined),
    gold: z.coerce.number().optional().catch(undefined),
    location: coerceString('').optional().catch(undefined),
    chapter: coerceString('').optional().catch(undefined),
    day: z.coerce.number().optional().catch(undefined),
    time: coerceString('').optional().catch(undefined)
  })
  .optional()
  .catch(undefined)

const memoryTypeSchema = z
  .enum(['event', 'decision', 'item', 'relationship'])
  .catch('event')

export const gameUpdateSchema = z.object({
  type: z.string().optional(),
  narration: coerceString(''),
  choices: z.array(choiceSchema).catch([]).transform(normalizeChoices),
  stateChanges: stateChangesSchema,
  affectionChanges: z
    .record(z.string(), z.coerce.number())
    .optional()
    .catch(undefined),
  affectionReason: coerceString('').optional().catch(undefined),
  flagsChanges: z
    .record(
      z.string(),
      z.union([z.boolean(), z.coerce.number(), z.coerce.string()])
    )
    .optional()
    .catch(undefined),
  harmonyChange: z.coerce.number().optional().catch(undefined),
  /** 头像精确匹配：本回合实际出场/被提及的角色 ID（路由层按白名单二次过滤） */
  presentCharacters: z
    .array(z.coerce.string())
    .max(4)
    .optional()
    .catch(undefined),
  newMemory: z
    .object({
      type: memoryTypeSchema,
      content: coerceString(''),
      importance: z.coerce.number().min(1).max(10).catch(5)
    })
    .optional()
    .catch(undefined),
  newItems: z
    .array(
      z.object({
        id: coerceString(''),
        name: coerceString('')
      })
    )
    .optional()
    .catch(undefined),
  scene: z
    .object({
      mood: coerceString(''),
      weather: coerceString(''),
      time: coerceString('')
    })
    .optional()
    .catch(undefined),
  ending: z
    .preprocess(
      (v) => (v === undefined || v === null ? '' : v),
      z.coerce
        .string()
        .refine(
          (v) => !/^(none|null|undefined|无|无结局|-)$/i.test(v),
          '非结局'
        )
        .catch('')
    )
    .optional()
    .catch(undefined)
})

export type ParsedGameUpdate = z.infer<typeof gameUpdateSchema>

// ---------- API 请求体校验（No.14 + #24） ----------

export const chatRequestSchema = z.object({
  saveId: z.string().optional(),
  message: z.string().max(2000).optional(),
  playerName: z.string().min(1).max(20).optional(),
  /** C1 重新生成：移除最后一轮对话后重掷叙述与选项 */
  regenerate: z.boolean().optional(),
  /** D4 调试面板：附带请求提示词/原始输出等诊断信息 */
  debug: z.boolean().optional()
})

export const createSaveRequestSchema = z.object({
  playerName: z.string().min(1).max(20)
})
