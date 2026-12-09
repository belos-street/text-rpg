export interface PlayerState {
  playerName: string
  hp: number
  maxHp: number
  mp: number
  maxMp: number
  gold: number
  location: string
  chapter: string
  day: number
  time: string
}

export type ActionTone = 'act' | 'care' | 'heart' | 'probe'

export interface Choice {
  id: string
  text: string
  /** 行动倾向：主动 / 谨慎 / 情感 / 试探（缺失时按 act 处理） */
  tone?: ActionTone
}

export interface SceneInfo {
  mood: string
  weather: string
  time: string
}

export interface StateChanges {
  hp?: number
  mp?: number
  gold?: number
  location?: string
  chapter?: string
  day?: number
  time?: string
}

export interface AffectionChanges {
  [characterId: string]: number
}

export interface GameEvent {
  type: 'event' | 'decision' | 'item' | 'relationship'
  content: string
  importance: number
}

export interface GameUpdate {
  type: 'game_update'
  narration: string
  choices: Choice[]
  stateChanges?: StateChanges
  affectionChanges?: AffectionChanges
  affectionReason?: string
  flagsChanges?: Record<string, number | boolean | string>
  harmonyChange?: number
  /** 本回合叙述中实际出场/被提及的角色 ID（头像精确匹配用，路由层按白名单过滤） */
  presentCharacters?: string[]
  newMemory?: GameEvent
  newItems?: { id: string; name: string }[]
  scene?: SceneInfo
  ending?: string
}

export interface Message {
  /** 稳定 id：读档时为 conversations.seq，新增消息由前端生成（React key / 记忆跳转依赖它） */
  id?: string
  role: 'user' | 'assistant' | 'system'
  content: string
  day?: number
  chapter?: string
  /** 本回合叙述中实际出场/被提及的角色 ID（LLM 结构化输出声明，用于头像精确匹配） */
  presentCharacters?: string[]
}

export interface SaveMeta {
  id: string
  name: string
  slot: number
  createdAt: string
  updatedAt: string
  playerName: string
  chapter: string
  location: string
  day: number
  time: string
  hp: number
  maxHp: number
  mp: number
  maxMp: number
  gold: number
}

export interface SaveData extends SaveMeta {
  relations: Relation[]
  inventory: InventoryItem[]
  memories: MemoryItem[]
  /** 剧情标记：主线过关条件/支线触发的结构化状态（B5） */
  flags?: Record<string, number | boolean | string>
  summary: string
  /** M3：上次真 LLM 摘要时的会话消息总数（触发节流用），undefined 表示尚未做过真摘要 */
  summarySeq?: number
  harmony: number
  scene: SceneInfo | null
}

export interface Relation {
  characterId: string
  characterName: string
  affection: number
  stage: string
  events: string[]
}

/** config.json characters 字段：面向 UI 的角色元数据（与女主 md 分工） */
export interface CharacterProfile {
  intro?: string
}

/** 女主档案 md 解析结果（GET /api/characters/[id] 返回，关系卡弹窗展示） */
export interface HeroineProfile {
  characterId: string
  characterName: string
  /** 档案首行标题，如「女主角 No.01 - 莉娅（光明神殿）」 */
  title: string
  /** 基础信息节的行（- **年龄**：15 岁 格式） */
  basics: string[]
  /** 性格关键词节正文 */
  personality: string
  /** 背景故事节正文 */
  background: string
}

export interface AffectionStage {
  max: number
  label: string
  actionDescriptions: string[]
}

export interface InventoryItem {
  itemId: string
  itemName: string
  quantity: number
}

export interface MemoryItem {
  id: string
  type: 'event' | 'decision' | 'item' | 'relationship'
  content: string
  importance: number
  createdAt: string
  day?: number
  messageIndex?: number
  chapter?: string
}
