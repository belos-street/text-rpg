'use client'

import { useEffect } from 'react'
import type { ActionTone, Choice } from '@/types'

interface ChoicePanelProps {
  choices: Choice[]
  onChoice: (choiceId: string) => void
  disabled?: boolean
}

const TONE_META: Record<
  ActionTone,
  { label: string; dot: string; text: string }
> = {
  act: { label: '主动', dot: 'bg-amber-400', text: 'text-amber-300/90' },
  care: { label: '谨慎', dot: 'bg-cyan-400', text: 'text-cyan-300/90' },
  heart: { label: '情感', dot: 'bg-pink-400', text: 'text-pink-300/90' },
  probe: { label: '试探', dot: 'bg-violet-400', text: 'text-violet-300/90' }
}

/** 行动卡：左侧倾向标签，右侧数字快捷键——先看"怎么做"，再决定"做什么" */
export function ChoicePanel({ choices, onChoice, disabled }: ChoicePanelProps) {
  // 数字键 1-4 快捷选择（输入框聚焦时不拦截）
  useEffect(() => {
    if (choices.length === 0 || disabled) return
    const handler = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT')
      ) {
        return
      }
      const index = Number(e.key) - 1
      if (!Number.isInteger(index) || index < 0 || index >= choices.length) {
        return
      }
      e.preventDefault()
      onChoice(choices[index].id)
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [choices, disabled, onChoice])

  if (choices.length === 0) return null

  return (
    <div className="border-t border-zinc-800/80 bg-[#0c1117]/95 px-4 py-3 backdrop-blur supports-[backdrop-filter]:bg-[#0c1117]/80">
      <div className="mx-auto max-w-3xl">
        <p className="mb-2 font-mono text-[10px] tracking-[0.18em] text-zinc-500">
          可选行动
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {choices.map((choice, i) => {
            const tone = TONE_META[choice.tone ?? 'act']
            return (
              <button
                key={`${choice.id}-${i}`}
                type="button"
                onClick={() => onChoice(choice.id)}
                disabled={disabled}
                className="group relative flex flex-col gap-2 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/60 px-3.5 py-3 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-amber-500/50 hover:bg-zinc-900 disabled:pointer-events-none disabled:opacity-50">
                <span
                  className={`flex items-center gap-1.5 font-mono text-[10px] tracking-[0.12em] ${tone.text}`}>
                  <i className={`size-1.5 rounded-full ${tone.dot}`} />
                  {tone.label}
                </span>
                <span className="pr-6 text-[13px] leading-relaxed text-zinc-200">
                  {choice.text}
                </span>
                <span className="absolute right-3 top-2.5 rounded border border-zinc-700/80 px-1.5 font-mono text-[10px] text-zinc-500 group-hover:border-amber-500/40 group-hover:text-amber-300/90">
                  {i + 1}
                </span>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
