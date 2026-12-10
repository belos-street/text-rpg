import {
  chapterKeyOf,
  loadEssentialGameData,
  loadMainQuestForChapter,
  loadStoryConfig
} from './game-data'
import { extractNarration } from './parser'
import type { MemoryItem, SaveData } from '@/types'

/** 注入提示词的记忆条数上限 */
const MEMORY_PROMPT_LIMIT = 15
/** 其中固定保留"最新"的名额，其余按重要度补齐 */
const MEMORY_RECENT_SHARE = 8
/** 逐字保留的最近回合数（更早的压成一句话，减少模型模仿历史句式） */
const RECENT_VERBATIM_TURNS = 2
/** 参与压缩的更早回合上限 */
const OLDER_TURNS_LIMIT = 3

/** 取第一句作为该回合的事实梗概（后面多是修辞，正是被复读的部分） */
function firstSentence(text: string, limit: number): string {
  const first = text.split(/[。！？!?…]/)[0]?.trim() || text.trim()
  return first.length > limit ? first.slice(0, limit) + '…' : first
}

/**
 * 历史分层：把早期回合压成一行摘要。
 * 逐字喂 5 段完整叙述会让 MoE 逐回合复读上一段的句式与用词
 * （「不是」密度随回合递增就是这么来的），压缩后只保留事实不保留文风。
 */
function summarizeOlderTurns(
  history: { role: string; content: string }[]
): string {
  const lines: string[] = []
  for (let i = 0; i < history.length; i++) {
    const msg = history[i]
    if (msg.role === 'user') {
      lines.push(`- 玩家：${firstSentence(msg.content, 30)}`)
      continue
    }
    if (msg.role !== 'assistant') continue
    const action = lines.at(-1)
    const line = `｜后续：${firstSentence(extractNarration(msg.content), 40)}`
    if (action?.startsWith('- 玩家')) lines[lines.length - 1] = action + line
    else lines.push(`- （无行动）${line}`)
  }
  return lines.join('\n')
}

/**
 * 记忆注入选择：最新的 8 条 + 重要度最高的 7 条（去重），共 15 条。
 * 只按时间取会让"高重要度老记忆"永远进不了提示词；只按重要度会丢掉近期进展。
 */
function selectMemoriesForPrompt(memories: MemoryItem[]): MemoryItem[] {
  const timeOf = (m: MemoryItem) => new Date(m.createdAt).getTime()
  const byTime = [...memories].sort((a, b) => timeOf(b) - timeOf(a))
  const recent = byTime.slice(0, MEMORY_RECENT_SHARE)
  const recentIds = new Set(recent.map((m) => m.id))
  const important = [...memories]
    .filter((m) => !recentIds.has(m.id))
    .sort((a, b) => b.importance - a.importance || timeOf(b) - timeOf(a))
    .slice(0, MEMORY_PROMPT_LIMIT - recent.length)
  // 输出仍按时间倒序，便于模型感知先后顺序
  return [...recent, ...important].sort((a, b) => timeOf(b) - timeOf(a))
}

export function loadGameContext(save: SaveData): string {
  const recentMemories = selectMemoriesForPrompt(save.memories)
    .map(
      (m) =>
        `[${m.type === 'event' ? '事件' : m.type === 'decision' ? '抉择' : m.type === 'item' ? '道具' : '关系'}][重要度${m.importance}] ${m.content}`
    )
    .join('\n')

  const relations = save.relations
    .map(
      (r) =>
        `- ${r.characterName}（ID: ${r.characterId}）：好感度 ${r.affection}（${r.stage}）`
    )
    .join('\n')

  const inventory = save.inventory
    .map((i) => `${i.itemName} x${i.quantity}`)
    .join(', ')

  const config = loadStoryConfig()
  const chapters = config.chapters ?? []
  const currentChapterIdx = chapters.indexOf(save.chapter)
  const nextChapter =
    currentChapterIdx >= 0 ? chapters[currentChapterIdx + 1] : undefined
  const activeFlags = Object.entries(save.flags ?? {})
    .filter(([, v]) => v)
    .map(([k]) => k)

  return [
    `【当前存档摘要】${save.summary}`,
    '',
    `【玩家状态】玩家:${save.playerName} HP:${save.hp}/${save.maxHp} MP:${save.mp}/${save.maxMp} 金币:${save.gold}`,
    `【当前位置】${save.location} | 第${save.day}天 | ${save.time}`,
    `【当前章节】${save.chapter}`,
    ...(save.scene
      ? [
          `【场景氛围】${save.scene.mood} · ${save.scene.weather} · ${save.scene.time}`
        ]
      : []),
    ...(chapters.length > 0
      ? [
          `【章节列表】${chapters.join('、')}（stateChanges.chapter 只能从列表中选择）`
        ]
      : []),
    ...(nextChapter
      ? [
          `【下一章】${nextChapter}（仅在当前章完成条件全部达成后才可推进；引擎只接受"当前章 → 下一章"，跳章会被忽略）`
        ]
      : []),
    ...(activeFlags.length > 0
      ? [`【剧情标记】${activeFlags.join('、')}`]
      : []),
    '',
    `【好感度】${save.harmony}/100`,
    '',
    '【角色关系】',
    relations,
    '',
    `【背包】${inventory || '空'}`,
    '',
    '【近期记忆】',
    recentMemories || '暂无重要记忆'
  ].join('\n')
}

// 静态系统提示词：不含任何易变的存档状态，保证跨回合字节稳定，
// 让 LM Studio 的前缀 KV cache 能命中（易变状态见 buildMessages 末尾的状态块）
function buildSystemPrompt(chapterKey: string | null): string {
  const config = loadStoryConfig()
  // M1/M2：女主档案按当前章节筛选，主线大纲只注入当前章节概要
  const gameRules = [
    loadEssentialGameData(chapterKey),
    '===== 主线剧情（总纲 + 当前章节概要 + 推进原则）=====',
    loadMainQuestForChapter(chapterKey)
  ].join('\n\n')

  const characterEmojiLines = Object.entries(config.characterEmoji)
    .map(([name, emoji]) => `- ${name} → ${emoji}`)
    .join('\n')

  const flagsLines = Object.entries(config.flags ?? {})
    .map(([id, desc]) => `- ${id}：${desc}`)
    .join('\n')

  return `你是「${config.title}」的文字冒险游戏AI主持人（GM）。你的任务是驱动剧情、扮演所有角色、描述场景，并根据玩家的选择推进故事。

${gameRules}

## 角色对话格式
每个角色的对话必须用以下格式，以便前端正确渲染 emoji：

【角色名】「对话内容」

例如（角色名和对话内容应根据实际角色档案生成）：
【角色A】「角色A的对话内容」
【角色B】「角色B的对话内容」

如果没有明确角色归属的旁白性对话，直接用「对话内容」即可。

## 角色与 emoji 对应关系
${characterEmojiLines || '- 无预设角色'}

## 可用剧情标记（flagsChanges）
${flagsLines || '-（本故事未定义）'}
当某项剧情节点达成时，在 flagsChanges 中把对应标记设为 true。只设置本次发生变化的标记。

## 输出格式
你的每次回复必须严格按照以下JSON格式输出，**不要使用markdown代码块包裹，直接输出纯JSON**：

{
  "type": "game_update",
  "narration": "场景描述、人物对话、剧情推进等文本内容。用流畅的中文叙述，包含环境描写、角色动作和表情。",
  "choices": [
    { "id": "A", "text": "选项A的文字", "tone": "act" },
    { "id": "B", "text": "选项B的文字", "tone": "care" },
    { "id": "C", "text": "选项C的文字", "tone": "heart" },
    { "id": "D", "text": "选项D的文字", "tone": "probe" }
  ],
  "stateChanges": {
    "hp": 新的HP数值（绝对值，如85表示HP变为85，不是增减量）,
    "mp": 新的MP数值（绝对值）,
    "gold": 新的金币数值（绝对值）,
    "location": "新位置（如有变化）",
    "day": 新的天数（绝对值）,
    "time": "时间变化"
  },
  "affectionChanges": {
    "角色ID": 好感度变化值（正负整数，-5到5。key 必须使用【角色关系】中括号内的 ID，如 "lia"，禁止使用角色名。只包含本回合确实发生变化的角色，无变化的角色省略）
  },
  "affectionReason": "一句话说明本次好感度变化的原因（无变化时省略此字段）",
  "flagsChanges": {
    "标记ID": true（key 使用【可用剧情标记】中的 ID，只设置本次发生变化的标记，无则省略整个字段）
  },
  "harmonyChange": 后宫和睦度变化值（-5到5之间的整数）,
  "presentCharacters": ["本回合叙述中实际出场或被对话提及的角色ID（使用【角色关系】中的ID，如 lia；最多4个；按出场顺序；无则省略此字段）"],
  "newMemory": {
    "type": "event|decision|item|relationship",
    "content": "重要记忆的简短描述",
    "importance": 1-10的整数
  },
  "newItems": [
    { "id": "道具ID", "name": "道具名称" }
  ],
  "scene": {
    "mood": "场景氛围",
    "weather": "天气",
    "time": "时间"
  },
  "ending": "当且仅当剧情抵达结局时，填写结局 ID（参照故事库 endings/index.md），非结局回合省略此字段"
}

记住：只输出纯JSON，不要markdown代码块，不要其他任何文字。

newMemory 为必填字段：每回合必须记录一条本回合最值得记住的内容（重要事件、关键抉择、获得道具、关系变化）。没有重大事件时也要记录关键对话或状态变化；importance 按影响程度给 1-10（日常 1-3，重要 4-7，重大转折 8-10）。

【叙述规则】
- 用流畅的中文写作，**禁止出现任何英文字母或英文单词**（人名、术语、拟声词也不例外，必要时用中文音译）；
- 必须以完整句子收尾，不允许中途停止或留下半句；
- 只描写本回合实际发生的事，不要预写玩家尚未做出的行动；
- 避免重复句式：「不是」整段最多出现 3 次，禁止连续使用「不是……而是……」的否定排比；
- 不要照搬上一回合的比喻、意象和开场方式，每回合换一种切入；
- 历史消息只用于回忆已发生的事实与对话，不要模仿其中的句式、用词和段落节奏；
- 叙述和选项都不要使用 emoji 表情符号。

【选项规则】（4 个选项，必须逐条满足）
- 每个选项都是玩家对**本段叙述最后一句**的直接回应，且是此刻立刻可以执行的具体行动；
- 只能引用**本段叙述中出现过**的人物、物品、地点和信息，不得把更早回合的内容当成当前场景；
- 4 个选项必须是不同行动（不同对象、不同态度或不同做法），禁止同义改写、禁止重复同一件事；
- 禁止「自由输入」「继续」「其他」这类占位选项；
- 选项文字必须全中文，不要夹杂英文单词；
- 每个选项必须带 tone 字段，只能是以下四个值之一：
  act = 主动推进、直接出手；care = 谨慎观察、确认后再动；
  heart = 情感表达、拉近关系；probe = 追问信息、打探设定。
- 4 个选项的 tone 尽量各不相同，避免全是 act。

游戏叙事规则（叙事原则/数值判定/好感度原则/剧情与选项等）见上方注入的《全局游戏规则》，必须严格遵守。

最新一封玩家消息会附带【当前游戏状态】块，请以其为准做出反应。章节推进必须遵守其中的【章节列表】。
`
}

export function buildMessages(
  save: SaveData | null,
  userInput: string,
  dialogueHistory: { role: string; content: string }[],
  relatedMemories?: {
    day: number | null
    chapter: string | null
    content: string
  }[]
): { role: 'system' | 'user' | 'assistant'; content: string }[] {
  const isFirstMessage = !save || dialogueHistory.length === 0
  const chapterKey = chapterKeyOf(save?.chapter)

  const messages: { role: 'system' | 'user' | 'assistant'; content: string }[] =
    [{ role: 'system', content: buildSystemPrompt(chapterKey) }]

  let olderHistoryBlock = ''
  if (save && dialogueHistory.length > 0) {
    // 历史分层：最近 2 回合逐字（assistant 压缩为纯叙述），更早的回合只留事实梗概。
    // 原文仍在 conversations 里，压缩的只是"注入提示词的形态"。
    const recentCount = RECENT_VERBATIM_TURNS * 2
    const recentHistory = dialogueHistory.slice(-recentCount)
    const olderHistory = dialogueHistory.slice(
      -(recentCount + OLDER_TURNS_LIMIT * 2),
      -recentCount
    )
    if (olderHistory.length > 0) {
      const digest = summarizeOlderTurns(olderHistory)
      if (digest) {
        olderHistoryBlock = `【前情提要】（更早回合的关键事实，不必复述其文风）\n${digest}\n\n`
      }
    }
    for (const msg of recentHistory) {
      if (msg.role === 'user' || msg.role === 'assistant') {
        messages.push({
          role: msg.role as 'user' | 'assistant',
          content:
            msg.role === 'assistant'
              ? extractNarration(msg.content)
              : msg.content
        })
      }
    }
  }

  // 易变状态放在消息序列末尾（而非 system 尾部）：
  // 静态前缀 + 历史保持字节稳定，可被前缀缓存命中，每回合只需 prefill 新增部分
  // RAG 阶段 2：FTS 检索到的早期剧情片段一并注入（易变，随状态块走）
  const recallBlock =
    relatedMemories && relatedMemories.length > 0
      ? `【相关回忆】（更早剧情中与本次行动相关的片段，仅供衔接参考）\n${relatedMemories
          .map(
            (m) =>
              `- （第${m.day ?? '?'}天${m.chapter ? `·${m.chapter}` : ''}）${
                m.content.length > 150
                  ? m.content.slice(0, 150) + '…'
                  : m.content
              }`
          )
          .join('\n')}\n\n`
      : ''

  const stateBlock = save
    ? `${olderHistoryBlock}${recallBlock}【当前游戏状态】\n${loadGameContext(save)}\n\n`
    : ''

  if (userInput) {
    messages.push({
      role: 'user',
      content: `${stateBlock}【玩家行动】\n${userInput}`
    })
  } else if (isFirstMessage) {
    messages.push({
      role: 'user',
      content: `${stateBlock}请开始游戏序章，描述主角醒来时的场景。`
    })
  } else {
    messages.push({
      role: 'user',
      content: `${stateBlock}请继续推进剧情。`
    })
  }

  return messages
}
