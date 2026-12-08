import { useRef, useCallback } from 'react'
import { generateId } from '@/lib/utils'
import type { Choice, Message, SaveData } from '@/types'

interface StreamChatCallbacks {
  onStreamStart: () => void
  onStreamContent: (content: string) => void
  onChoices: (choices: Choice[]) => void
  /** 回合结束后的权威存档快照（服务端已应用全部 clamp/增量规则） */
  onSave: (save: SaveData) => void
  onAffectionReason: (reason: string) => void
  onMessage: (msg: Message) => void
  onError: (msg: Message) => void
  onStreamEnd: () => void
  /** D4 调试面板：URL 带 ?debug=1 时接收服务端诊断数据 */
  onDebug?: (payload: Record<string, unknown>) => void
}

export interface SendMessageOptions {
  /** C1 重新生成：服务端移除最后一轮后重掷叙述与选项 */
  regenerate?: boolean
}

export function useStreamChat(callbacks: StreamChatCallbacks) {
  const abortRef = useRef<AbortController | null>(null)
  const isStreamingRef = useRef(false)

  const sendMessage = useCallback(
    async (
      sid: string,
      msg: string,
      playerNameForNew?: string,
      options?: SendMessageOptions
    ) => {
      if (isStreamingRef.current) return
      isStreamingRef.current = true
      callbacks.onStreamStart()

      const controller = new AbortController()
      abortRef.current = controller

      // 流式累积的叙述（服务端只发增量）；done 事件的 narration 为权威值
      let narration = ''
      let hasReceivedContent = false
      let presentCharacters: string[] | undefined
      let finalNarration: string | null = null
      let messageDay: number | undefined
      let messageChapter: string | undefined

      try {
        // D4：URL 带 ?debug=1 时请求服务端附带诊断信息
        const debugEnabled =
          typeof window !== 'undefined' &&
          new URLSearchParams(window.location.search).has('debug')
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            saveId: sid,
            message: msg || '',
            playerName: playerNameForNew || undefined,
            regenerate: options?.regenerate || undefined,
            debug: debugEnabled || undefined
          }),
          signal: controller.signal
        })

        if (!res.ok) {
          const errData = await res.json()
          throw new Error(errData.error || '请求失败')
        }

        const reader = res.body?.getReader()
        if (!reader) throw new Error('无法读取响应流')

        const decoder = new TextDecoder()
        let buffer = ''

        const handlePayload = (payload: Record<string, unknown>) => {
          if (payload.error) {
            callbacks.onError({
              role: 'assistant',
              content: `[错误] ${payload.error}`
            })
            return
          }

          if (payload.persistError) {
            callbacks.onError({
              role: 'assistant',
              content: `[系统] ${payload.persistError}`
            })
            return
          }

          if (payload.debug) {
            callbacks.onDebug?.(payload.debug as Record<string, unknown>)
            return
          }

          // done 事件里的 narration 是完整叙述（权威值），不能再追加到增量累积上
          const isDone = payload.done === true

          if (typeof payload.narration === 'string') {
            if (isDone) {
              finalNarration = payload.narration
            } else {
              narration = payload.narrationReset
                ? payload.narration
                : narration + payload.narration
              if (!hasReceivedContent && narration !== '') {
                hasReceivedContent = true
                callbacks.onStreamContent('')
              }
              callbacks.onStreamContent(narration)
            }
          }

          if (payload.choices) {
            callbacks.onChoices(payload.choices as Choice[])
          }

          if (payload.presentCharacters) {
            presentCharacters = payload.presentCharacters as string[]
          }

          if (payload.affectionReason) {
            callbacks.onAffectionReason(payload.affectionReason as string)
          }

          if (payload.save) {
            const snapshot = payload.save as SaveData
            messageDay = snapshot.day
            messageChapter = snapshot.chapter
            callbacks.onSave(snapshot)
          }
        }

        while (true) {
          const { done, value } = await reader.read()
          if (done) break

          buffer += decoder.decode(value, { stream: true })
          const lines = buffer.split('\n')
          buffer = lines.pop() || ''

          for (const line of lines) {
            if (!line.startsWith('data: ')) continue
            try {
              handlePayload(JSON.parse(line.slice(6)))
            } catch {
              // skip parse errors for partial lines
            }
          }
        }

        // 正常收尾：done 事件携带权威叙述；
        // 玩家中断时退回已累积的内容（服务端同样会持久化这一段）
        const content = finalNarration ?? narration
        if (content) {
          callbacks.onMessage({
            id: generateId(),
            role: 'assistant',
            content,
            presentCharacters,
            day: messageDay,
            chapter: messageChapter
          })
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          // 中断：保留已生成的内容，避免界面消失但刷新后又出现
          if (narration) {
            callbacks.onMessage({
              id: generateId(),
              role: 'assistant',
              content: narration,
              presentCharacters,
              day: messageDay,
              chapter: messageChapter
            })
          }
        } else {
          callbacks.onError({
            role: 'assistant',
            content: `[系统] ${err instanceof Error ? err.message : '未知错误'}`
          })
        }
      } finally {
        isStreamingRef.current = false
        callbacks.onStreamEnd()
        abortRef.current = null
      }
    },
    [callbacks]
  )

  const stop = useCallback(() => {
    // 只负责中断：解锁与收尾统一由 sendMessage 的 finally 处理，
    // 避免提前解锁后立刻重发，与服务端旧请求的持久化产生竞态
    abortRef.current?.abort()
  }, [])

  return { sendMessage, stop, isStreamingRef }
}
