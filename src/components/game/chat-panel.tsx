'use client'

import { memo, useCallback, useEffect, useRef, useMemo, useState } from 'react'
import { ArrowDown } from 'lucide-react'
import { ScrollArea } from '@/components/ui/scroll-area'
import { NarrativeText } from './narrative-text'
import { CharacterAvatar } from './character-avatar'
import type { Message, Relation } from '@/types'

interface ChatPanelProps {
  messages: Message[]
  isStreaming: boolean
  currentStreamContent: string
  characterEmoji?: Record<string, string>
  /** 存档中的关系列表：提供角色名 → 头像 ID 的提及检测映射 */
  relations?: Relation[]
  emptyTitle?: string
  emptySubtitle?: string
  selectedDay: number
  currentDay: number
}

/** 聊天头像最多并排显示的提及角色数 */
const MAX_MENTIONED = 3
/** 距底部小于该值视为"贴在底部"，才允许自动跟随 */
const AT_BOTTOM_THRESHOLD = 80
/** 距底部超过该值时显示"回到底部"按钮 */
const JUMP_BUTTON_THRESHOLD = 240

type NameIdPair = { id: string; name: string }

/** 检测内容中提及的角色（按 relations 顺序，取前 MAX_MENTIONED 个） */
function detectMentioned(
  content: string,
  avatarMap: Map<string, string>
): NameIdPair[] {
  const mentioned: NameIdPair[] = []
  for (const [name, id] of avatarMap) {
    if (content.includes(name)) {
      mentioned.push({ id, name })
      if (mentioned.length >= MAX_MENTIONED) break
    }
  }
  return mentioned
}

// Q4 前端性能：消息行 memo 化——流式期间 currentStreamContent 每 chunk 变化
// 触发列表重渲染时，历史消息行因 props 引用稳定而跳过重渲染
interface MessageRowProps {
  msg: Message
  globalIdx: number
  delay: number
  characterEmoji?: Record<string, string>
  avatarMap: Map<string, string>
  relationById: Map<string, Relation>
}

const MessageRow = memo(function MessageRow({
  msg,
  globalIdx,
  delay,
  characterEmoji,
  avatarMap,
  relationById
}: MessageRowProps) {
  const mentioned = useMemo(() => {
    if (msg.role !== 'assistant') return []
    // 优先用 LLM 声明的在场角色（避免"身影"误命中"影"这类子串误匹配），
    // 旧消息无声明字段时回退子串检测
    if (msg.presentCharacters && msg.presentCharacters.length > 0) {
      const pairs = msg.presentCharacters
        .map((id) => relationById.get(id))
        .filter((r): r is Relation => r !== undefined)
        .map((r) => ({ id: r.characterId, name: r.characterName }))
      if (pairs.length > 0) return pairs.slice(0, MAX_MENTIONED)
    }
    return detectMentioned(msg.content, avatarMap)
  }, [msg.role, msg.content, msg.presentCharacters, avatarMap, relationById])

  return (
    <div
      data-msg-index={globalIdx}
      className={`flex ${msg.role === 'user' ? 'justify-end' : 'flex-col items-start gap-1'} animate-message-enter transition-shadow duration-300`}
      style={{ animationDelay: `${Math.min(delay, 0.3)}s` }}>
      {msg.role === 'assistant' && (
        <AvatarRail mentioned={mentioned} characterEmoji={characterEmoji} />
      )}
      <div
        className={`max-w-[85%] rounded-2xl px-4 py-3 ${
          msg.role === 'user'
            ? 'bg-primary/20 text-primary-foreground rounded-br-md shadow-[0_0_0_1px_rgba(94,106,210,0.2),0_2px_8px_rgba(0,0,0,0.3)]'
            : 'bg-zinc-800/50 text-zinc-100 rounded-bl-md border border-zinc-700/50 shadow-[0_0_0_1px_rgba(255,255,255,0.04),0_2px_8px_rgba(0,0,0,0.3)]'
        }`}>
        {msg.role === 'user' ? (
          <p className="whitespace-pre-wrap text-narrative text-zinc-100">
            <span className="inline-flex items-start gap-1.5">
              <span className="shrink-0 text-base leading-relaxed">🧑</span>
              <span>{msg.content}</span>
            </span>
          </p>
        ) : (
          <NarrativeText text={msg.content} characterEmoji={characterEmoji} />
        )}
      </div>
    </div>
  )
})

/** assistant 消息左侧头像列：提及角色头像并排，无提及回退叙事者 🌙 */
function AvatarRail({
  mentioned,
  characterEmoji
}: {
  mentioned: NameIdPair[]
  characterEmoji?: Record<string, string>
}) {
  if (mentioned.length === 0) {
    return (
      <div className="size-7 shrink-0 rounded-full bg-zinc-800/80 border border-zinc-700/50 flex items-center justify-center text-xs leading-none">
        🌙
      </div>
    )
  }
  return (
    <div className="flex -space-x-1.5 shrink-0">
      {mentioned.map(({ id, name }) => (
        <CharacterAvatar
          key={id}
          characterId={id}
          characterName={name}
          fallbackEmoji={characterEmoji?.[name]}
          className="size-7 text-xs ring-1 ring-zinc-900"
        />
      ))}
    </div>
  )
}

// 单日内的消息分页上限：超出时只渲染最新一页，"加载更早"按钮按页展开
const MESSAGE_PAGE_SIZE = 50

export function ChatPanel({
  messages,
  isStreaming,
  currentStreamContent,
  characterEmoji,
  relations,
  emptyTitle,
  emptySubtitle,
  selectedDay,
  currentDay
}: ChatPanelProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const [dayMessageLimit, setDayMessageLimit] = useState(MESSAGE_PAGE_SIZE)
  const isAtBottomRef = useRef(true)
  const [showJumpButton, setShowJumpButton] = useState(false)

  const avatarMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const r of relations ?? []) map.set(r.characterName, r.characterId)
    return map
  }, [relations])
  const relationById = useMemo(
    () => new Map((relations ?? []).map((r) => [r.characterId, r])),
    [relations]
  )
  const streamingMentioned = useMemo(
    () => detectMentioned(currentStreamContent, avatarMap),
    [currentStreamContent, avatarMap]
  )

  const scrollToBottom = useCallback((behavior: ScrollBehavior) => {
    const el = viewportRef.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior })
  }, [])

  const handleViewportScroll = useCallback(() => {
    const el = viewportRef.current
    if (!el) return
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight
    isAtBottomRef.current = distance < AT_BOTTOM_THRESHOLD
    setShowJumpButton(distance > JUMP_BUTTON_THRESHOLD)
  }, [])

  const displayMessages = useMemo(
    () => messages.filter((m) => m.role !== 'system'),
    [messages]
  )

  const filteredMessages = useMemo(
    () => displayMessages.filter((m) => (m.day ?? 1) === selectedDay),
    [displayMessages, selectedDay]
  )

  // 切换查看的日期时重置分页（渲染期状态调整，官方推荐模式）
  const [prevSelectedDay, setPrevSelectedDay] = useState(selectedDay)
  if (prevSelectedDay !== selectedDay) {
    setPrevSelectedDay(selectedDay)
    setDayMessageLimit(MESSAGE_PAGE_SIZE)
  }

  const hiddenCount = Math.max(0, filteredMessages.length - dayMessageLimit)
  const visibleMessages = useMemo(
    () =>
      hiddenCount > 0 ? filteredMessages.slice(hiddenCount) : filteredMessages,
    [filteredMessages, hiddenCount]
  )

  const globalIndexMap = useMemo(() => {
    const map: number[] = []
    for (let i = 0; i < displayMessages.length; i++) {
      if ((displayMessages[i].day ?? 1) === selectedDay) {
        map.push(i)
      }
    }
    return map
  }, [displayMessages, selectedDay])

  const loadEarlier = useCallback(() => {
    setDayMessageLimit((limit) => limit + MESSAGE_PAGE_SIZE)
  }, [])

  // 新消息/切换日期：平滑滚到底（玩家手动上翻时不打扰）
  useEffect(() => {
    if (isAtBottomRef.current) scrollToBottom('smooth')
  }, [filteredMessages.length, scrollToBottom])

  // 流式内容：即时跟随（smooth 会被下一个 chunk 打断产生抖动）
  useEffect(() => {
    if (isAtBottomRef.current) scrollToBottom('auto')
  }, [currentStreamContent, scrollToBottom])

  return (
    <div className="relative flex flex-col flex-1 min-h-0">
      <ScrollArea
        className="flex-1 px-4"
        ref={scrollRef}
        viewportRef={viewportRef}
        onViewportScroll={handleViewportScroll}>
        <div className="space-y-4 py-4 max-w-3xl mx-auto">
          {filteredMessages.length === 0 && !isStreaming && (
            <div className="flex flex-col items-center justify-center h-full min-h-[200px] text-zinc-600">
              {displayMessages.length === 0 ? (
                <>
                  <p className="text-lg">{emptyTitle || '冒险即将开始...'}</p>
                  <p className="text-sm">
                    {emptySubtitle || '输入你的名字，开启异世界之旅'}
                  </p>
                </>
              ) : (
                <>
                  <p className="text-lg">第 {selectedDay} 天没有记录</p>
                  <p className="text-sm">在侧边栏「章节」里选择其他日期查看</p>
                </>
              )}
            </div>
          )}

          {hiddenCount > 0 && (
            <button
              onClick={loadEarlier}
              className="mx-auto block text-xs text-zinc-500 hover:text-zinc-300 px-3 py-1.5 rounded-full border border-zinc-800 bg-zinc-900/50 transition-colors">
              加载更早的消息（还有 {hiddenCount} 条）
            </button>
          )}

          {visibleMessages.map((msg, j) => {
            const globalIdx = globalIndexMap[hiddenCount + j]
            return (
              <MessageRow
                key={msg.id ?? `${selectedDay}-${globalIdx}`}
                msg={msg}
                globalIdx={globalIdx}
                delay={j * 0.04}
                characterEmoji={characterEmoji}
                avatarMap={avatarMap}
                relationById={relationById}
              />
            )
          })}

          {isStreaming &&
            currentStreamContent &&
            selectedDay === currentDay && (
              <div className="flex flex-col items-start gap-1">
                <AvatarRail
                  mentioned={streamingMentioned}
                  characterEmoji={characterEmoji}
                />
                <div className="max-w-[85%] rounded-2xl rounded-bl-md border border-zinc-700/50 bg-zinc-800/50 px-4 py-3 shadow-[0_0_0_1px_rgba(255,255,255,0.04),0_2px_8px_rgba(0,0,0,0.3)]">
                  <span className="whitespace-pre-wrap text-narrative">
                    <NarrativeText
                      text={currentStreamContent}
                      characterEmoji={characterEmoji}
                    />
                    <span className="inline-block w-1.5 h-4 bg-primary/70 ml-0.5 animate-stream-cursor" />
                  </span>
                </div>
              </div>
            )}
        </div>
      </ScrollArea>

      {showJumpButton && (
        <button
          type="button"
          aria-label="回到底部"
          onClick={() => scrollToBottom('smooth')}
          className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-zinc-700/60 bg-zinc-900/95 text-xs text-zinc-300 shadow-[0_4px_16px_rgba(0,0,0,0.4)] hover:text-zinc-100 hover:border-zinc-600 transition-colors">
          <ArrowDown className="size-3.5" />
          回到底部
        </button>
      )}
    </div>
  )
}
