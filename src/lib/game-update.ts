import { loadStoryConfig } from './game-data'
import { getAffectionStage } from './affection'
import { generateId } from './utils'
import type { ParsedGameUpdate } from './schema'
import type { SaveData } from '@/types'

/**
 * AI 输出 → 存档状态变更的唯一转换层（纯函数，不写库）。
 * 路由层持久化与前端渲染都以这里的结果为准，避免两端各写一份 clamp 规则导致漂移。
 */

/** 单回合好感度变化硬执法上限（B6） */
const AFFECTION_STEP_LIMIT = 10

export interface GameUpdateResult {
  /** 需要写回存档的字段（仅含实际变化的部分） */
  update: Partial<SaveData>
  /** 结局 ID：写入跨存档全局进度，不属于存档字段 */
  ending?: string
  /** 好感度变化原因（前端浮动提示用） */
  affectionReason?: string
  /** 白名单过滤后的在场角色 ID（前端头像用） */
  presentCharacters?: string[]
}

/** 状态变更的唯一合法入口：数值 clamp 到合法区间、day 只增不减、章节枚举校验 */
function applyStateChanges(
  save: SaveData,
  changes: NonNullable<ParsedGameUpdate['stateChanges']>
): Partial<SaveData> {
  const next: Partial<SaveData> = {}
  if (changes.hp !== undefined) {
    next.hp = Math.max(0, Math.min(save.maxHp, changes.hp))
  }
  if (changes.mp !== undefined) {
    next.mp = Math.max(0, Math.min(save.maxMp, changes.mp))
  }
  if (changes.gold !== undefined) {
    next.gold = Math.max(0, changes.gold)
  }
  if (changes.day !== undefined) {
    next.day = Math.max(save.day, Math.floor(changes.day))
  }
  if (changes.location) next.location = changes.location
  if (changes.chapter) {
    // B8：章节枚举校验——不在配置列表中的章节变更直接忽略
    const chapters = loadStoryConfig().chapters
    if (
      !chapters ||
      chapters.length === 0 ||
      chapters.includes(changes.chapter)
    ) {
      next.chapter = changes.chapter
    }
  }
  if (changes.time) next.time = changes.time
  return next
}

export function applyGameUpdate(
  save: SaveData,
  parsed: ParsedGameUpdate
): GameUpdateResult {
  const update: Partial<SaveData> = {}

  if (parsed.stateChanges) {
    Object.assign(update, applyStateChanges(save, parsed.stateChanges))
  }

  if (parsed.affectionChanges) {
    update.relations = save.relations.map((r) => {
      const raw = parsed.affectionChanges![r.characterId] ?? 0
      const change = Math.max(
        -AFFECTION_STEP_LIMIT,
        Math.min(AFFECTION_STEP_LIMIT, raw)
      )
      if (change === 0) return r
      const affection = Math.max(0, Math.min(100, r.affection + change))
      return { ...r, affection, stage: getAffectionStage(affection) }
    })
  }

  if (parsed.harmonyChange !== undefined) {
    update.harmony = Math.max(
      0,
      Math.min(100, save.harmony + parsed.harmonyChange)
    )
  }

  if (parsed.newItems) {
    const inventory = [...save.inventory]
    for (const newItem of parsed.newItems) {
      const existing = inventory.find((i) => i.itemId === newItem.id)
      if (existing) {
        existing.quantity += 1
      } else {
        inventory.push({
          itemId: newItem.id,
          itemName: newItem.name,
          quantity: 1
        })
      }
    }
    update.inventory = inventory
  }

  if (parsed.newMemory) {
    const event = parsed.newMemory
    const exists = save.memories.some(
      (m) => m.type === event.type && m.content === event.content
    )
    if (!exists) {
      update.memories = [
        ...save.memories,
        {
          id: generateId(),
          type: event.type,
          content: event.content,
          importance: event.importance,
          createdAt: new Date().toISOString(),
          day: save.day,
          chapter: save.chapter
        }
      ]
    }
  }

  if (parsed.scene) {
    update.scene = parsed.scene
  }

  if (parsed.flagsChanges) {
    // B5：剧情标记合并（LLM 只能输出配置声明的白名单 key——由结构化输出语法层保证）
    update.flags = { ...(save.flags ?? {}), ...parsed.flagsChanges }
  }

  const result: GameUpdateResult = { update }
  if (parsed.ending) result.ending = parsed.ending
  if (parsed.affectionReason) result.affectionReason = parsed.affectionReason
  if (parsed.presentCharacters) {
    // 只保留白名单内的角色 ID（防编造 ID），最多 4 个
    const validIds = new Set(save.relations.map((r) => r.characterId))
    const ids = parsed.presentCharacters
      .filter((id) => validIds.has(id))
      .slice(0, 4)
    if (ids.length > 0) result.presentCharacters = ids
  }
  return result
}
