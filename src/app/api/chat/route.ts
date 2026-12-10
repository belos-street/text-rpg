import { NextRequest } from 'next/server'
import { buildMessages } from '@/lib/prompts'
import { streamChat, checkConfig } from '@/lib/ai'
import { applyGameUpdate } from '@/lib/game-update'
import {
  createInitialSave,
  getSave,
  updateSave,
  appendConversation,
  getConversation,
  countConversation,
  summarizeConversation,
  popLastTurn,
  searchMemories,
  type MemoryHit
} from '@/lib/storage'
import { summarizeSaveIfStale } from '@/lib/summary'
import { loadStoryConfig } from '@/lib/game-data'
import {
  parseGameUpdate,
  narrationPreview,
  inspectTurnOutput,
  normalizeNarration
} from '@/lib/parser'
import { chatRequestSchema } from '@/lib/schema'
import { unlockEnding } from '@/lib/global-progress'
import type { ParsedGameUpdate } from '@/lib/schema'
import type { SaveData, Message } from '@/types'

export const runtime = 'nodejs'

/**
 * 字符串感知的花括号平衡追踪：判断流式输出里的 game_update JSON 是否已闭合。
 * （叙述文本中出现的 { } 不计入，避免闭合判断永远不成立）
 */
function createJsonBalanceTracker() {
  let depth = 0
  let inString = false
  let escaped = false
  let started = false
  return {
    push(chunk: string) {
      for (const ch of chunk) {
        if (inString) {
          if (escaped) escaped = false
          else if (ch === '\\') escaped = true
          else if (ch === '"') inString = false
          continue
        }
        if (ch === '"') inString = true
        else if (ch === '{') {
          depth++
          started = true
        } else if (ch === '}') depth--
      }
    },
    get isClosed() {
      return started && depth <= 0 && !inString
    }
  }
}

export async function POST(req: NextRequest) {
  const configError = checkConfig()
  if (configError) {
    return Response.json({ error: configError }, { status: 400 })
  }

  let rawBody: unknown
  try {
    rawBody = await req.json()
  } catch {
    return Response.json({ error: '请求体必须是合法 JSON' }, { status: 400 })
  }

  const bodyResult = chatRequestSchema.safeParse(rawBody)
  if (!bodyResult.success) {
    return Response.json(
      {
        error: `请求参数不合法: ${bodyResult.error.issues[0]?.message ?? ''}`
      },
      { status: 400 }
    )
  }
  const { saveId, message, playerName, regenerate, debug } = bodyResult.data

  const encoder = new TextEncoder()
  const sseHeaders = {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive'
  }

  let save: SaveData | null = null

  if (saveId) {
    save = getSave(saveId)
  }

  if (!save && playerName) {
    save = createInitialSave(playerName)
  }

  if (!save) {
    return Response.json({ error: '未找到存档' }, { status: 404 })
  }

  // C1 重新生成：移除最后一轮对话，状态以首次生成为准（narration/choices 重掷）
  const isRegenerate = regenerate === true
  if (isRegenerate) {
    const popped = await popLastTurn(save.id)
    if (!popped) {
      return Response.json({ error: '没有可重新生成的回合' }, { status: 400 })
    }
  }

  // #18：提示词只需最近 10 条（buildMessages 内部窗口一致），长战役不再全量加载
  const dialogueHistory = getConversation(save.id, 10)
  const storyConfig = loadStoryConfig()

  // RAG 阶段 2：FTS 检索早期剧情片段（AI_RECALL=off 可关；消息总数超阈值才启用，
  // 更早的内容才叫"回忆"，提示词窗口内的不需要检索）
  const RECALL_MIN_MESSAGES = Number(process.env.AI_RECALL_MIN || 14)
  let relatedMemories: MemoryHit[] = []
  if (
    message &&
    !isRegenerate &&
    (process.env.AI_RECALL || 'on').toLowerCase() !== 'off' &&
    countConversation(save.id) > RECALL_MIN_MESSAGES
  ) {
    // 检索词只用玩家输入与当前地点：角色名列表会把大量无关片段召回
    const recallQuery = [message, save.location].join(' ')
    relatedMemories = searchMemories(save.id, recallQuery, { limit: 6 })
  }

  // C2 固定开场序章：新档且配置了 openingNarration 时零延迟返回，不调用 LLM
  if (
    !message &&
    dialogueHistory.length === 0 &&
    storyConfig.openingNarration
  ) {
    const opening = storyConfig.openingNarration
    const userMsg: Message = {
      role: 'user',
      content: '开始游戏',
      day: save.day,
      chapter: save.chapter
    }
    const assistantMsg: Message = {
      role: 'assistant',
      content: opening,
      day: save.day,
      chapter: save.chapter
    }
    await appendConversation(save.id, [userMsg, assistantMsg])

    const stream = new ReadableStream({
      start(controller) {
        const emit = (payload: Record<string, unknown>) =>
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(payload)}\n\n`)
          )
        emit({ narration: opening, choices: [] })
        emit({ done: true, narration: opening })
        controller.close()
      }
    })
    return new Response(stream, { headers: sseHeaders })
  }

  const messages = buildMessages(
    save,
    message || '',
    dialogueHistory,
    relatedMemories
  )

  const stream = new ReadableStream({
    async start(controller) {
      const emit = (payload: Record<string, unknown>) => {
        try {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(payload)}\n\n`)
          )
        } catch {
          // 客户端已断开（玩家点了停止）：忽略写入失败，持久化照常进行
        }
      }

      let fullContent = ''
      let parsed: ParsedGameUpdate | null = null
      let lastPreview = ''

      // 单次生成：把增量叙述推给前端，返回本次的完整原文与解析结果。
      // 拆成函数是为了失败时能整体重掷（前端用 narrationReset 覆盖残稿）。
      const runAttempt = async () => {
        let attemptContent = ''
        let attemptParsed: ParsedGameUpdate | null = null
        let parseAttempted = false
        const balance = createJsonBalanceTracker()

        try {
          for await (const chunk of streamChat(messages, req.signal)) {
            // 玩家点了停止：立刻收手，只持久化已生成的部分（与前端展示保持一致）
            if (req.signal.aborted) break
            attemptContent += chunk
            balance.push(chunk)

            // JSON 闭合后只解析一次：尾随 chunk 不再重复解析（避免 O(n²)）
            if (!parseAttempted && balance.isClosed) {
              parseAttempted = true
              attemptParsed = parseGameUpdate(attemptContent)
            }

            // 增量叙述：只发新增片段（服务端保证拼接后等于当前预览），
            // 不再每 chunk 重发全文；出现非前缀跳变时用 narrationReset 让前端整体替换
            const preview = attemptParsed?.narration || narrationPreview(attemptContent)
            const payload: Record<string, unknown> = {}
            if (preview !== lastPreview) {
              if (preview.startsWith(lastPreview)) {
                payload.narration = preview.slice(lastPreview.length)
              } else {
                payload.narration = preview
                payload.narrationReset = true
              }
              lastPreview = preview
            }
            if (attemptParsed?.choices?.length) {
              payload.choices = attemptParsed.choices
            }
            if (Object.keys(payload).length > 0) emit(payload)
          }
        } catch (error) {
          if (!req.signal.aborted) {
            emit({
              error: error instanceof Error ? error.message : '未知错误'
            })
            throw error
          }
        }
        return { content: attemptContent, parsed: attemptParsed }
      }

      // 输出不合格（空/截断/元评论/英文/选项不足）时静默重掷一次：
      // MoE 偶发在回合末闭合叙述或吐出"关于这个问题…"，重抛比把坏回合交给玩家划算
      const MAX_ATTEMPTS = 2
      let problem: string | null = null
      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        try {
          const result = await runAttempt()
          fullContent = result.content
          parsed = result.parsed
        } catch {
          // 传输层错误已经提示过玩家，重试无意义
          break
        }
        if (req.signal.aborted) break
        problem = inspectTurnOutput(parsed, fullContent)
        if (!problem) break
        if (attempt < MAX_ATTEMPTS) {
          console.warn(`[chat] 本回合输出不合格（${problem}），静默重掷一次`)
          // 先清空前端残稿，新回合从头流式覆盖
          emit({ narration: '', narrationReset: true })
          lastPreview = ''
        } else {
          console.warn(`[chat] 重掷后仍不合格（${problem}），按现状返回`)
        }
      }

      // 引号等非规范写法在落库前统一收口，避免被下一回合当风格模仿
      if (parsed) {
        parsed = { ...parsed, narration: normalizeNarration(parsed.narration) }
      }

      const finalNarration = parsed?.narration || narrationPreview(fullContent)
      let updatedSave: SaveData | null = null
      let presentCharacters: string[] | undefined
      let affectionReason: string | undefined

      try {
        const userMsg: Message = {
          role: 'user',
          content: message || '开始游戏',
          day: save!.day,
          chapter: save!.chapter
        }
        // LLM 完全失败（如模型服务离线）时只保留玩家消息，
        // 空 assistant 消息入库会污染历史并误导后续回合
        const msgs: Message[] = [userMsg]
        if (fullContent.trim()) {
          // 解析失败会退化成纯文本入库——本回合没有选项，留下信号便于排查模型稳定性
          if (!parsed) {
            console.warn(
              `[chat] 结构化解析失败，按纯文本存储（${fullContent.length} 字，本回合无选项）`
            )
          }
          const assistantMsg: Message = {
            role: 'assistant',
            // 已解析时存清洗后的结构化结果，避免非规范写法回流成下一回合的风格样本
            content: parsed ? JSON.stringify(parsed) : fullContent,
            day: save!.day,
            chapter: save!.chapter
          }
          msgs.push(assistantMsg)
        }
        await appendConversation(save!.id, msgs)

        // #18：启发式摘要只需最近 6 条
        const updatedDialogueHistory = getConversation(save!.id, 6)
        const updateData: Partial<SaveData> = {
          summary: summarizeConversation(updatedDialogueHistory, save!.summary)
        }

        if (parsed) {
          // 状态变更统一走 applyGameUpdate（与前端共用同一套 clamp 规则）；
          // C1 重新生成只重掷叙述与选项，不重复应用增量
          const freshSave = getSave(save!.id) || save!
          const result = applyGameUpdate(freshSave, parsed)
          presentCharacters = result.presentCharacters
          affectionReason = result.affectionReason
          if (!isRegenerate) {
            Object.assign(updateData, result.update)
            if (result.ending) {
              // C6：结局解锁写入跨存档全局进度
              try {
                unlockEnding(result.ending)
              } catch (progressError) {
                console.error('[chat] 结局图鉴解锁失败:', progressError)
              }
            }
          }
        }

        updatedSave = await updateSave(save!.id, updateData)

        // M3 真 LLM 摘要：累计足够新消息后异步执行，不阻塞本回合响应；
        // 失败静默（下回合重试），AI_SUMMARY=off 可关闭
        const summarySeq = save!.summarySeq
        const prevSummary = save!.summary
        const totalMessages = countConversation(save!.id)
        void summarizeSaveIfStale(
          save!.id,
          prevSummary,
          getConversation(save!.id, 14),
          totalMessages,
          summarySeq
        ).catch(() => {})

        // D4 调试面板：附带诊断信息（请求提示词预览/原始输出/解析结果/耗时）
        if (debug) {
          emit({
            debug: {
              requestMessages: messages.map((m) => ({
                role: m.role,
                chars: m.content.length,
                preview: m.content.slice(0, 800)
              })),
              totalPromptChars: messages.reduce(
                (sum, m) => sum + m.content.length,
                0
              ),
              rawOutput: fullContent.slice(0, 2000),
              rawOutputChars: fullContent.length,
              parsedOk: !!parsed,
              choicesCount: parsed?.choices?.length ?? 0,
              relatedMemories: relatedMemories.length,
              totalMessages
            }
          })
        }
      } catch (error) {
        console.error('[chat] 存档持久化失败:', error)
        emit({
          persistError:
            '本回合进度保存失败，最新状态可能未写入存档，请查看服务端日志'
        })
      }

      // 终止事件：携带权威叙述与存档快照，前端以它为准渲染最终状态
      emit({
        done: true,
        narration: finalNarration,
        choices: parsed?.choices ?? [],
        presentCharacters,
        affectionReason,
        save: updatedSave ?? undefined
      })

      try {
        controller.close()
      } catch {}
    }
  })

  return new Response(stream, { headers: sseHeaders })
}
