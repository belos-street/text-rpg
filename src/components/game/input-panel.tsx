'use client'

import type React from 'react'

import { useState, useRef, useEffect } from 'react'
import { Send, Square } from 'lucide-react'
import { Button } from '@/components/ui/button'

interface InputPanelProps {
  onSend: (message: string) => void
  onStop: () => void
  isStreaming: boolean
  disabled?: boolean
  placeholder?: string
}

const MAX_TEXTAREA_HEIGHT = 160

export function InputPanel({
  onSend,
  onStop,
  isStreaming,
  disabled,
  placeholder
}: InputPanelProps) {
  const [input, setInput] = useState('')
  const [history, setHistory] = useState<string[]>([])
  const [historyIndex, setHistoryIndex] = useState(-1)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  // 随内容自动增高（上限 MAX_TEXTAREA_HEIGHT，超出内部滚动）
  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT)}px`
  }, [input])

  const submit = () => {
    const text = input.trim()
    if (!text || isStreaming || disabled) return
    onSend(text)
    setHistory((prev) => [text, ...prev.slice(0, 19)])
    setHistoryIndex(-1)
    setInput('')
    textareaRef.current?.focus()
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    submit()
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter 发送，Shift+Enter 换行；输入法组合中不拦截
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      submit()
      return
    }
    // 光标在首行时按 ↑/↓ 回溯历史输入
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && history.length > 0) {
      const el = e.currentTarget
      const atStart = el.selectionStart === 0 && el.selectionEnd === 0
      if (e.key === 'ArrowUp' && !atStart) return
      if (e.key === 'ArrowDown' && historyIndex < 0) return
      e.preventDefault()
      const next =
        e.key === 'ArrowUp'
          ? Math.min(historyIndex + 1, history.length - 1)
          : historyIndex - 1
      setHistoryIndex(next)
      setInput(next >= 0 ? history[next] : '')
    }
  }

  return (
    <div className="border-t border-zinc-800 bg-zinc-950/95 backdrop-blur supports-[backdrop-filter]:bg-zinc-950/80 px-4 py-3">
      <form onSubmit={handleSubmit} className="max-w-3xl mx-auto flex gap-2">
        <textarea
          ref={textareaRef}
          id="action-input"
          name="action"
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder || '输入你的行动……也可以自由输入任何内容'}
          disabled={disabled}
          aria-label="输入你的行动"
          className="flex-1 min-h-10 max-h-40 resize-none rounded-md border border-zinc-700 bg-zinc-900/50 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/50 focus-visible:border-primary/50 disabled:cursor-not-allowed disabled:opacity-50"
        />
        {isStreaming ? (
          <Button
            type="button"
            variant="destructive"
            size="icon"
            aria-label="停止生成"
            onClick={onStop}
            className="shrink-0">
            <Square className="size-4 fill-current" />
          </Button>
        ) : (
          <Button
            type="submit"
            variant="default"
            size="icon"
            aria-label="发送"
            disabled={!input.trim() || disabled}
            className="shrink-0">
            <Send className="size-4" />
          </Button>
        )}
      </form>
    </div>
  )
}
