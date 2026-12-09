'use client'

import { MapPin } from 'lucide-react'
import { getAffectionStageLabel } from '@/lib/affection'
import { timeEmoji } from '@/lib/utils'
import { CharacterAvatar } from './character-avatar'
import type { AffectionStage, PlayerState, Relation } from '@/types'

interface SceneBoardProps {
  state: PlayerState
  relations: Relation[]
  /** 上回合 LLM 声明的在场角色 ID，缺失时按好感度取前 3 位 */
  presentIds?: string[]
  characterEmoji?: Record<string, string>
  affectionStages: AffectionStage[]
}

/** 左栏场景板：地点、时间、在场角色——回答"我现在在哪、和谁在一起" */
export function SceneBoard({
  state,
  relations,
  presentIds,
  characterEmoji,
  affectionStages
}: SceneBoardProps) {
  const present = (
    presentIds && presentIds.length > 0
      ? relations.filter((r) => presentIds.includes(r.characterId))
      : [...relations].sort((a, b) => b.affection - a.affection).slice(0, 3)
  ).slice(0, 4)

  return (
    <aside className="hidden lg:flex w-56 shrink-0 flex-col gap-4 overflow-y-auto px-4 py-5 border-r border-zinc-800/70 bg-[#0b0f14]/60">
      <section>
        <h2 className="text-[10px] font-medium tracking-[0.18em] text-zinc-500 mb-2">
          场景
        </h2>
        <div className="relative overflow-hidden rounded-xl border border-zinc-800 bg-gradient-to-br from-[#1b2733] via-[#121a22] to-[#0d1319] p-3 min-h-[112px] flex flex-col justify-end">
          <div
            aria-hidden
            className="absolute inset-0 opacity-40"
            style={{
              backgroundImage:
                'linear-gradient(rgba(255,255,255,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.04) 1px, transparent 1px)',
              backgroundSize: '18px 18px'
            }}
          />
          <div
            aria-hidden
            className="absolute -top-6 right-2 size-20 rounded-full bg-amber-400/10 blur-xl"
          />
          <div className="relative flex items-center gap-1.5 text-[13px] text-zinc-100">
            <MapPin className="size-3.5 text-amber-400/80" />
            <span className="truncate">{state.location || '未知之地'}</span>
          </div>
          <div className="relative mt-1.5 flex items-center gap-1.5 text-[11px] text-zinc-500">
            <span aria-hidden>{timeEmoji(state.time)}</span>
            <span className="tabular-nums">
              {state.chapter} · 第 {state.day} 天 · {state.time}
            </span>
          </div>
        </div>
      </section>

      <section>
        <h2 className="text-[10px] font-medium tracking-[0.18em] text-zinc-500 mb-2">
          {presentIds && presentIds.length > 0 ? '在场' : '相关角色'}
        </h2>
        <div className="flex flex-col gap-1.5">
          {present.length === 0 && (
            <p className="text-xs text-zinc-600 px-1">暂未遇见任何人</p>
          )}
          {present.map((r) => (
            <div
              key={r.characterId}
              className="flex items-center gap-2.5 rounded-lg border border-zinc-800 bg-zinc-900/50 px-2.5 py-2">
              <CharacterAvatar
                characterId={r.characterId}
                characterName={r.characterName}
                fallbackEmoji={characterEmoji?.[r.characterName]}
                className="size-7 text-xs"
              />
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs text-zinc-200">
                  {r.characterName}
                </div>
                <div className="text-[10px] text-zinc-500">
                  {getAffectionStageLabel(r.affection, affectionStages)}
                </div>
              </div>
              <span className="shrink-0 font-mono text-[10px] text-amber-400/90 tabular-nums">
                ♥{r.affection}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2 className="text-[10px] font-medium tracking-[0.18em] text-zinc-500 mb-2">
          章节
        </h2>
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 px-3 py-2.5 text-[11px] text-zinc-400">
          <div className="flex items-center justify-between">
            <span>当前</span>
            <span className="text-zinc-200">{state.chapter || '序章'}</span>
          </div>
          <div className="mt-1.5 flex items-center justify-between">
            <span>进度</span>
            <span className="font-mono text-zinc-300">第 {state.day} 天</span>
          </div>
        </div>
      </section>
    </aside>
  )
}
