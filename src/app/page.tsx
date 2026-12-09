'use client'

import { useState, useRef, useCallback, useEffect, useMemo } from 'react'
import { Menu, RefreshCw, Download, ChevronLeft } from 'lucide-react'
import { SceneBoard } from '@/components/game/scene-board'
import { StatusRail } from '@/components/game/status-rail'
import { ChatPanel } from '@/components/game/chat-panel'
import { ChoicePanel } from '@/components/game/choice-panel'
import { DebugPanel } from '@/components/game/debug-panel'
import { InputPanel } from '@/components/game/input-panel'
import { Sidebar } from '@/components/game/sidebar'
import { TitleScreen } from '@/components/game/title-screen'
import { DeleteConfirmDialog } from '@/components/game/delete-confirm-dialog'
import { useStreamChat } from '@/hooks/use-stream-chat'
import {
  extractChoices,
  extractNarration,
  parseGameUpdate,
  narrationPreview
} from '@/lib/parser'
import { generateId, timeEmoji } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import type {
  PlayerState,
  Choice,
  Message,
  Relation,
  InventoryItem,
  MemoryItem,
  SaveMeta,
  SaveData,
  AffectionStage,
  CharacterProfile
} from '@/types'

const DEFAULT_PLAYER_STATE: PlayerState = {
  playerName: '',
  hp: 0,
  maxHp: 0,
  mp: 0,
  maxMp: 0,
  gold: 0,
  location: '',
  chapter: '',
  day: 1,
  time: ''
}

interface Toast {
  id: string
  text: string
}

export default function GamePage() {
  const [gameStarted, setGameStarted] = useState(false)
  const [nameInput, setNameInput] = useState('')
  const [saveId, setSaveId] = useState<string | null>(null)
  const [playerState, setPlayerState] =
    useState<PlayerState>(DEFAULT_PLAYER_STATE)
  const [messages, setMessages] = useState<Message[]>([])
  const playerStateRef = useRef(playerState)
  const messagesRef = useRef(messages)
  const gameStartedRef = useRef(false)
  const [choices, setChoices] = useState<Choice[]>([])
  const [isStreaming, setIsStreaming] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [thinkingSeconds, setThinkingSeconds] = useState(0)
  const [currentStreamContent, setCurrentStreamContent] = useState('')
  const [showSidebar, setShowSidebar] = useState(false)
  const [selectedDay, setSelectedDay] = useState<number>(1)
  const [relations, setRelations] = useState<Relation[]>([])
  const [inventory, setInventory] = useState<InventoryItem[]>([])
  const [memories, setMemories] = useState<MemoryItem[]>([])
  const [harmony, setHarmony] = useState(50)
  const [showTitleScreen, setShowTitleScreen] = useState(true)
  const [showNewGame, setShowNewGame] = useState(false)
  const [saves, setSaves] = useState<SaveMeta[]>([])
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [savesLoading, setSavesLoading] = useState(true)
  const [characterEmoji, setCharacterEmoji] = useState<Record<string, string>>(
    {}
  )
  const [affectionStages, setAffectionStages] = useState<AffectionStage[]>([])
  const [characters, setCharacters] = useState<
    Record<string, CharacterProfile>
  >({})
  const [toasts, setToasts] = useState<Toast[]>([])
  const [configError, setConfigError] = useState<string | null>(null)
  const [endingCount, setEndingCount] = useState<number | null>(null)
  // D4 调试面板：仅当 URL 带 ?debug=1 时启用
  const [debugEnabled] = useState(
    () =>
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).has('debug')
  )
  const [debugData, setDebugData] = useState<Record<string, unknown> | null>(
    null
  )
  const [storyConfig, setStoryConfig] = useState({
    title: '加载中',
    subtitle: '',
    loadingText: '加载中……',
    emptyChatTitle: '加载中',
    emptyChatSubtitle: ''
  })

  // ref 同步放在 effect 中（渲染期赋值在并发模式下可能读到旧值）
  useEffect(() => {
    playerStateRef.current = playerState
  }, [playerState])
  useEffect(() => {
    messagesRef.current = messages
  }, [messages])

  const pushToast = useCallback((text: string) => {
    const id = generateId()
    setToasts((prev) => [...prev, { id, text }])
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id))
    }, 4000)
  }, [])

  const displayMessages = useMemo(
    () => messages.filter((m) => m.role !== 'system'),
    [messages]
  )

  // 场景板"在场角色"：取最近一条声明了 presentCharacters 的 assistant 消息
  const presentIds = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i]
      if (m.role === 'assistant' && m.presentCharacters?.length) {
        return m.presentCharacters
      }
    }
    return undefined
  }, [messages])

  const streamCallbacks = useRef({
    onStreamStart: () => {
      setIsStreaming(true)
      setIsLoading(true)
      setCurrentStreamContent('')
      setChoices([])
      setThinkingSeconds(0)
    },
    onStreamContent: (content: string) => {
      if (content === '') {
        setIsLoading(false)
      } else {
        setCurrentStreamContent(content)
      }
    },
    onChoices: (c: Choice[]) => setChoices(c),
    // 状态变更由服务端统一应用（applyGameUpdate），前端只负责渲染权威快照
    onSave: (save: SaveData) => {
      setPlayerState((prev) => ({
        ...prev,
        playerName: save.playerName,
        hp: save.hp,
        maxHp: save.maxHp,
        mp: save.mp,
        maxMp: save.maxMp,
        gold: save.gold,
        location: save.location,
        chapter: save.chapter,
        day: save.day,
        time: save.time
      }))
      if (save.day !== playerStateRef.current.day) {
        setSelectedDay(save.day)
      }
      setRelations(save.relations ?? [])
      setInventory(save.inventory ?? [])
      setHarmony(save.harmony ?? 50)
      // 新记忆补上 messageIndex（本回合即将追加的 assistant 消息位置），供侧边栏跳转
      const nextIndex = messagesRef.current.filter(
        (m) => m.role !== 'system'
      ).length
      setMemories(
        (save.memories ?? []).map((mem) =>
          mem.messageIndex != null ? mem : { ...mem, messageIndex: nextIndex }
        )
      )
    },
    onAffectionReason: (reason: string) => {
      // C3 好感度即时反馈：浮动提示（4 秒自动消失）
      pushToast(`💫 ${reason}`)
    },
    onMessage: (msg: Message) => {
      setMessages((prev) => [
        ...prev,
        {
          ...msg,
          id: msg.id ?? generateId(),
          day: msg.day ?? playerStateRef.current.day,
          chapter: msg.chapter ?? playerStateRef.current.chapter
        }
      ])
    },
    onError: (msg: Message) => {
      setMessages((prev) => [
        ...prev,
        {
          ...msg,
          id: generateId(),
          day: playerStateRef.current.day,
          chapter: playerStateRef.current.chapter
        }
      ])
    },
    onDebug: (payload: Record<string, unknown>) => {
      setDebugData(payload)
    },
    onStreamEnd: () => {
      setIsStreaming(false)
      setIsLoading(false)
      setCurrentStreamContent('')
    }
  })

  const { sendMessage, stop } = useStreamChat(streamCallbacks.current)

  // 本地模型 prefill 可能很慢：等待首 token 时显示已等待秒数
  const isWaitingFirstToken = isLoading && !currentStreamContent
  useEffect(() => {
    if (!isWaitingFirstToken) return
    const timer = setInterval(() => setThinkingSeconds((s) => s + 1), 1000)
    return () => clearInterval(timer)
  }, [isWaitingFirstToken])

  const loadConfig = useCallback(() => {
    fetch('/api/config')
      .then((r) => r.json())
      .then((cfg) => {
        setConfigError(null)
        setCharacterEmoji(cfg.characterEmoji || {})
        setAffectionStages(cfg.affectionStages || [])
        setCharacters(cfg.characters || {})
        setStoryConfig({
          title: cfg.title || '未命名故事',
          subtitle: cfg.subtitle || '',
          loadingText: cfg.loadingText || '加载中……',
          emptyChatTitle: cfg.emptyChatTitle || '欢迎',
          emptyChatSubtitle: cfg.emptyChatSubtitle || ''
        })
        if (cfg.initialState && !gameStartedRef.current) {
          // 防竞态：读档/开局后 config 才 resolve 时，不用初始值覆盖存档状态
          setPlayerState((prev) => ({ ...prev, ...cfg.initialState }))
        }
      })
      .catch((error) => {
        console.error('[config] 故事配置加载失败:', error)
        setConfigError('故事配置加载失败')
        setStoryConfig((prev) => ({
          ...prev,
          title: '配置加载失败',
          loadingText: '加载失败，请刷新重试'
        }))
      })
  }, [])

  useEffect(() => {
    loadConfig()

    const params = new URLSearchParams(window.location.search)
    const loadId = params.get('load')
    const fetchSaves = () => {
      fetch('/api/saves')
        .then((r) => r.json())
        .then((data) => {
          setSaves(data.saves || [])
          setSavesLoading(false)
        })
        .catch(() => setSavesLoading(false))
    }
    if (loadId) {
      fetch(`/api/saves/${loadId}`)
        .then((r) => r.json())
        .then((data) => {
          if (data.save) {
            setIsLoading(true)
            applySaveData(data.save)
            applyHistory(data)
            setIsLoading(false)
            setSavesLoading(false)
          } else {
            // 存档不存在/已损坏：回退到标题屏存档列表，避免永远停在"正在检查存档……"
            console.error('[load] 存档不存在:', loadId)
            fetchSaves()
          }
        })
        .catch((error) => {
          console.error('[load] 读取存档失败:', error)
          fetchSaves()
        })
    } else {
      fetchSaves()
    }

    // C6 结局图鉴：标题屏展示全局解锁进度
    fetch('/api/progress')
      .then((r) => r.json())
      .then((data) => {
        setEndingCount(data.unlockedEndings?.length ?? 0)
      })
      .catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function applySaveData(save: SaveData) {
    setSaveId(save.id)
    setPlayerState({
      playerName: save.playerName,
      hp: save.hp,
      maxHp: save.maxHp,
      mp: save.mp,
      maxMp: save.maxMp,
      gold: save.gold,
      location: save.location,
      chapter: save.chapter,
      day: save.day,
      time: save.time
    })
    setRelations(save.relations || [])
    setInventory(save.inventory || [])
    setMemories(save.memories || [])
    setHarmony(save.harmony ?? 50)
    setSelectedDay(save.day)
    setShowTitleScreen(false)
    setGameStarted(true)
    gameStartedRef.current = true
  }

  // #19：读档后的历史恢复逻辑（?load= 与 loadSave 共用）
  function applyHistory(data: { save: SaveData; history: Message[] }) {
    if (!data.history || data.history.length === 0) return
    const saveDay = data.save.day || 1
    const saveChapter = data.save.chapter || ''
    const displayHistory = data.history
      .filter((m: Message) => m.role !== 'system')
      .map((m: Message) => {
        if (m.role !== 'assistant') {
          return {
            ...m,
            day: m.day ?? saveDay,
            chapter: m.chapter ?? saveChapter
          }
        }
        // assistant 原始 JSON 行：提取叙述 + presentCharacters（头像精确匹配）
        const parsed = parseGameUpdate(m.content)
        return {
          ...m,
          content:
            parsed && parsed.narration !== ''
              ? parsed.narration
              : narrationPreview(m.content),
          presentCharacters: parsed?.presentCharacters,
          day: m.day ?? saveDay,
          chapter: m.chapter ?? saveChapter
        }
      })
    setMessages(displayHistory)
    setMemories((prev) =>
      prev.map((mem) => {
        if (mem.messageIndex != null) return mem
        const idx = displayHistory.findIndex(
          (m: Message) =>
            m.role === 'assistant' &&
            mem.content.length > 10 &&
            m.content.includes(mem.content)
        )
        if (idx !== -1) {
          return {
            ...mem,
            messageIndex: idx,
            day: displayHistory[idx].day,
            chapter: displayHistory[idx].chapter
          }
        }
        return {
          ...mem,
          day: mem.day ?? saveDay,
          chapter: mem.chapter ?? saveChapter
        }
      })
    )
    const lastAssistant = [...data.history]
      .reverse()
      .find((m: Message) => m.role === 'assistant')
    if (lastAssistant) {
      const restored = extractChoices(lastAssistant.content)
      if (restored.length > 0) setChoices(restored)
    }
  }

  const startNewGame = useCallback(async () => {
    if (!nameInput.trim() || gameStarted) return
    const name = nameInput.trim()
    setPlayerState((prev) => ({ ...prev, playerName: name }))
    setShowTitleScreen(false)
    setGameStarted(true)
    gameStartedRef.current = true
    setIsLoading(true)

    try {
      const res = await fetch('/api/saves', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerName: name })
      })
      const data = await res.json()
      if (!res.ok || !data.save) {
        throw new Error(data.error || `创建存档失败（HTTP ${res.status}）`)
      }
      setSaveId(data.save.id)
      setRelations(data.save.relations)
      setInventory(data.save.inventory)
      setMemories(data.save.memories)
      setHarmony(data.save.harmony)
      setPlayerState((prev) => ({
        ...prev,
        playerName: data.save.playerName,
        hp: data.save.hp,
        maxHp: data.save.maxHp,
        mp: data.save.mp,
        maxMp: data.save.maxMp,
        gold: data.save.gold,
        location: data.save.location,
        chapter: data.save.chapter,
        day: data.save.day,
        time: data.save.time
      }))
      sendMessage(data.save.id, '', name)
    } catch (err) {
      setIsLoading(false)
      const reason = err instanceof Error ? err.message : '未知错误'
      setMessages([
        {
          id: generateId(),
          role: 'assistant',
          content: `创建存档失败：${reason}\n\n请检查服务端日志后重新开始游戏。`,
          day: 1
        }
      ])
    }
  }, [nameInput, gameStarted, sendMessage])

  const loadSave = useCallback(async (id: string) => {
    setIsLoading(true)
    try {
      const res = await fetch(`/api/saves/${id}`)
      const data = await res.json()
      if (data.save) {
        applySaveData(data.save)
        applyHistory(data)
        setIsLoading(false)
      } else {
        console.error('[load] 存档不存在:', id)
        setIsLoading(false)
      }
    } catch {
      setIsLoading(false)
    }
  }, [])

  async function handleDeleteSave(id: string) {
    try {
      await fetch(`/api/saves/${id}`, { method: 'DELETE' })
      setSaves((prev) => prev.filter((s) => s.id !== id))
    } catch {}
    setDeleteTarget(null)
  }

  // C1 重新生成：移除最后一轮后重掷叙述与选项（状态以首次生成为准）
  const handleRegenerate = useCallback(() => {
    if (!saveId || isStreaming) return
    const lastUserIdx = messages.map((m) => m.role).lastIndexOf('user')
    if (lastUserIdx === -1) return
    const lastUser = messages[lastUserIdx]
    // 与服务端 popLastTurn 对齐：界面同步移除最后一轮，避免出现两条 assistant
    setMessages(messages.slice(0, lastUserIdx))
    setChoices([])
    sendMessage(saveId, lastUser.content, undefined, { regenerate: true })
  }, [saveId, isStreaming, messages, sendMessage])

  // C5 导出故事日志为 Markdown
  const handleExport = useCallback(async () => {
    if (!saveId) return
    try {
      const res = await fetch(`/api/saves/${saveId}`)
      const data = await res.json()
      if (!data.save) return
      const lines: string[] = [
        `# ${storyConfig.title}`,
        '',
        `- 玩家：${data.save.playerName}`,
        `- 章节：${data.save.chapter}（第 ${data.save.day} 天 · ${data.save.time}）`,
        `- 地点：${data.save.location}`,
        '',
        '---',
        ''
      ]
      for (const m of data.history as Message[]) {
        if (m.role === 'user') {
          lines.push(`> 🧑 **${m.content}**`, '')
        } else {
          lines.push(
            m.content.startsWith('{') ? extractNarration(m.content) : m.content,
            ''
          )
        }
      }
      const blob = new Blob([lines.join('\n')], {
        type: 'text/markdown;charset=utf-8'
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${data.save.playerName}-第${data.save.day}天.md`
      a.click()
      URL.revokeObjectURL(url)
    } catch (error) {
      console.error('[export] 导出失败:', error)
    }
  }, [saveId, storyConfig.title])

  const handleChoice = useCallback(
    (choiceId: string) => {
      if (!saveId || isStreaming) return
      const choice = choices.find((c) => c.id === choiceId)
      if (!choice) return
      setMessages((prev) => [
        ...prev,
        {
          id: generateId(),
          role: 'user',
          content: choice.text,
          day: playerState.day,
          chapter: playerState.chapter
        }
      ])
      setChoices([])
      sendMessage(saveId, choice.text)
    },
    [
      saveId,
      isStreaming,
      choices,
      sendMessage,
      playerState.day,
      playerState.chapter
    ]
  )

  const handleSendMessage = useCallback(
    (msg: string) => {
      if (!saveId || isStreaming) return
      setMessages((prev) => [
        ...prev,
        {
          id: generateId(),
          role: 'user',
          content: msg,
          day: playerState.day,
          chapter: playerState.chapter
        }
      ])
      setChoices([])
      sendMessage(saveId, msg)
    },
    [saveId, isStreaming, sendMessage, playerState.day, playerState.chapter]
  )

  const handleStop = useCallback(() => {
    stop()
  }, [stop])

  // 返回存档选择：清空当前会话状态并刷新存档列表，避免只能刷新页面
  const handleBackToTitle = useCallback(() => {
    if (isStreaming) return
    setShowTitleScreen(true)
    setShowNewGame(false)
    setGameStarted(false)
    gameStartedRef.current = false
    setMessages([])
    setChoices([])
    setCurrentStreamContent('')
    setSelectedDay(1)
    setSaveId(null)
    setSavesLoading(true)
    fetch('/api/saves')
      .then((r) => r.json())
      .then((data) => {
        setSaves(data.saves || [])
        setSavesLoading(false)
      })
      .catch(() => setSavesLoading(false))
  }, [isStreaming])

  if (showTitleScreen) {
    return (
      <>
        <TitleScreen
          storyConfig={storyConfig}
          saves={saves}
          savesLoading={savesLoading}
          endingCount={endingCount}
          showNewGame={showNewGame}
          nameInput={nameInput}
          onNameInputChange={setNameInput}
          onShowNewGame={setShowNewGame}
          onStartNewGame={startNewGame}
          onLoadSave={loadSave}
          onDeleteSave={setDeleteTarget}
        />
        {configError && (
          <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 px-4 py-2 rounded-full bg-zinc-900/95 border border-zinc-700/60 text-xs text-zinc-200">
            <span>{configError}</span>
            <button
              type="button"
              onClick={loadConfig}
              className="text-primary hover:underline">
              重试
            </button>
          </div>
        )}
        <DeleteConfirmDialog
          open={deleteTarget !== null}
          onClose={() => setDeleteTarget(null)}
          onConfirm={() => deleteTarget && handleDeleteSave(deleteTarget)}
        />
      </>
    )
  }

  return (
    <div className="flex flex-col h-[100dvh] bg-transparent">
      <header className="flex items-center justify-between border-b border-zinc-800 bg-zinc-950/95 px-4 py-2">
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            aria-label="返回存档选择"
            className="h-8 text-xs text-zinc-500"
            onClick={handleBackToTitle}
            disabled={isStreaming}>
            <ChevronLeft className="size-3.5 sm:mr-1" />
            <span className="hidden sm:inline">存档</span>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="打开侧边栏"
            className="h-8 w-8 text-zinc-500"
            onClick={() => setShowSidebar(!showSidebar)}>
            <Menu className="size-4" />
          </Button>
          <h1 className="hidden sm:block text-sm font-medium text-zinc-300">
            {storyConfig.title}
          </h1>
          <span className="hidden md:block text-[10px] font-mono text-zinc-600 truncate max-w-[220px]">
            {timeEmoji(playerState.time)} {playerState.chapter} · 第
            {playerState.day}天 · {playerState.time}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            aria-label="重新生成"
            className="h-8 text-xs text-zinc-500"
            onClick={handleRegenerate}
            disabled={isStreaming || messages.length === 0}>
            <RefreshCw className="size-3.5 sm:mr-1" />
            <span className="hidden sm:inline">重新生成</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label="导出故事日志"
            className="h-8 text-xs text-zinc-500"
            onClick={handleExport}>
            <Download className="size-3.5 sm:mr-1" />
            <span className="hidden sm:inline">导出</span>
          </Button>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">
        <SceneBoard
          state={playerState}
          relations={relations}
          presentIds={presentIds}
          characterEmoji={characterEmoji}
          affectionStages={affectionStages}
        />
        <div className="flex flex-col flex-1 min-w-0">
          {isLoading && !currentStreamContent && messages.length === 0 ? (
            <div className="flex-1 flex items-center justify-center">
              <div className="flex flex-col items-center gap-4 text-zinc-500">
                <div className="relative">
                  <div className="size-12 rounded-full border-2 border-zinc-800 border-t-primary animate-spin" />
                  <div className="absolute inset-0 flex items-center justify-center">
                    <span className="text-lg">📖</span>
                  </div>
                </div>
                <p className="text-sm animate-stream-cursor">
                  {storyConfig.loadingText}
                </p>
              </div>
            </div>
          ) : (
            <>
              <ChatPanel
                messages={messages}
                isStreaming={isStreaming}
                currentStreamContent={currentStreamContent}
                characterEmoji={characterEmoji}
                relations={relations}
                emptyTitle={storyConfig.emptyChatTitle}
                emptySubtitle={storyConfig.emptyChatSubtitle}
                selectedDay={selectedDay}
                currentDay={playerState.day}
              />
              {isLoading && !currentStreamContent && messages.length > 0 && (
                <div className="flex justify-center py-3">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-zinc-800/50 text-xs text-zinc-500">
                    <span className="inline-flex gap-1">
                      <span
                        className="size-1.5 rounded-full bg-zinc-400 animate-dot-bounce"
                        style={{ animationDelay: '0ms' }}
                      />
                      <span
                        className="size-1.5 rounded-full bg-zinc-400 animate-dot-bounce"
                        style={{ animationDelay: '200ms' }}
                      />
                      <span
                        className="size-1.5 rounded-full bg-zinc-400 animate-dot-bounce"
                        style={{ animationDelay: '400ms' }}
                      />
                    </span>
                    思考中{thinkingSeconds > 0 ? ` · ${thinkingSeconds}s` : ''}
                  </span>
                </div>
              )}
              <ChoicePanel
                choices={choices}
                onChoice={handleChoice}
                disabled={isStreaming}
              />
            </>
          )}
          <InputPanel
            onSend={handleSendMessage}
            onStop={handleStop}
            isStreaming={isStreaming}
            placeholder="输入你的行动……也可以自由输入任何内容"
          />
        </div>
        <StatusRail
          state={playerState}
          relations={relations}
          memories={memories}
          affectionStages={affectionStages}
          onOpenArchive={() => setShowSidebar(true)}
        />
        <Sidebar
          relations={relations}
          inventory={inventory}
          memories={memories}
          messages={displayMessages}
          harmony={harmony}
          open={showSidebar}
          onClose={() => setShowSidebar(false)}
          characters={characters}
          characterEmoji={characterEmoji}
          onGift={async (itemId, characterId) => {
            if (!saveId) return
            try {
              const res = await fetch('/api/gift', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ saveId, itemId, characterId })
              })
              const data = await res.json()
              if (!res.ok || !data.success) {
                throw new Error(data.error || '赠送失败')
              }
              setInventory(data.inventory)
              setRelations(data.relations)
              setMessages((prev) => [
                ...prev,
                {
                  id: generateId(),
                  role: 'assistant',
                  content: data.giftMessage,
                  day: playerStateRef.current.day,
                  chapter: playerStateRef.current.chapter
                }
              ])
              pushToast(
                `🎁 ${data.giftMessage}（好感 +${data.affectionChange}）`
              )
            } catch (error) {
              console.error('[gift] 赠送失败:', error)
            }
          }}
          affectionStages={affectionStages}
          selectedDay={selectedDay}
          currentDay={playerState.day}
          onDayChange={setSelectedDay}
          onMemoryClick={(idx) => {
            const el = document.querySelector(`[data-msg-index="${idx}"]`)
            el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
            el?.classList.add('ring-2', 'ring-primary/50')
            setTimeout(
              () => el?.classList.remove('ring-2', 'ring-primary/50'),
              2000
            )
          }}
        />
      </div>

      {debugEnabled && <DebugPanel data={debugData} />}

      <DeleteConfirmDialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && handleDeleteSave(deleteTarget)}
      />

      {/* C3 好感度/赠送即时反馈 */}
      {toasts.length > 0 && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 flex flex-col-reverse items-center gap-2 pointer-events-none">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className="px-4 py-2 rounded-full bg-zinc-900/95 border border-zinc-700/60 text-xs text-zinc-200 shadow-[0_4px_16px_rgba(0,0,0,0.4)] animate-message-enter max-w-[80vw] truncate">
              {toast.text}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
