'use client'

import { Archive } from 'lucide-react'
import { getAffectionStageLabel } from '@/lib/affection'
import type { AffectionStage, MemoryItem, PlayerState, Relation } from '@/types'

interface StatusRailProps {
  state: PlayerState
  relations: Relation[]
  memories: MemoryItem[]
  affectionStages: AffectionStage[]
  onOpenArchive: () => void
}

function VitalBar({
  label,
  name,
  value,
  max,
  barClass
}: {
  label: string
  name: string
  value: number
  max?: number
  barClass: string
}) {
  const percent = max && max > 0 ? Math.min(100, (value / max) * 100) : 0
  return (
    <div className="flex items-center gap-2">
      <span
        aria-label={name}
        title={name}
        className="w-7 shrink-0 text-center text-[11px]">
        {label}
      </span>
      {max ? (
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-800">
          <div
            className={`h-full rounded-full transition-all duration-500 ${barClass}`}
            style={{ width: `${percent}%` }}
          />
        </div>
      ) : (
        <span className="flex-1" />
      )}
      <span className="w-12 shrink-0 text-right font-mono text-[10px] text-zinc-400 tabular-nums">
        {max ? `${value}/${max}` : value}
      </span>
    </div>
  )
}

/** 右栏状态轨：数值、关系、记忆入口——桌面端常驻，窄屏收进侧边抽屉 */
export function StatusRail({
  state,
  relations,
  memories,
  affectionStages,
  onOpenArchive
}: StatusRailProps) {
  const topRelations = [...relations]
    .sort((a, b) => b.affection - a.affection)
    .slice(0, 3)
  const latestMemories = [...memories]
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .slice(0, 2)

  return (
    <aside className="hidden md:flex w-60 shrink-0 flex-col gap-4 overflow-y-auto px-4 py-5 border-l border-zinc-800/70 bg-[#0b0f14]/60">
      <section>
        <h2 className="text-[10px] font-medium tracking-[0.18em] text-zinc-500 mb-2">
          状态
        </h2>
        <div className="flex flex-col gap-2 rounded-lg border border-zinc-800 bg-zinc-900/40 px-3 py-3">
          <VitalBar
            label="❤️"
            name="体力"
            value={state.hp}
            max={state.maxHp}
            barClass="bg-gradient-to-r from-emerald-600 to-emerald-400"
          />
          <VitalBar
            label="💧"
            name="心力"
            value={state.mp}
            max={state.maxMp}
            barClass="bg-gradient-to-r from-sky-600 to-sky-400"
          />
          <VitalBar
            label="💰"
            name="金币"
            value={state.gold}
            barClass="bg-gradient-to-r from-amber-600 to-amber-400"
          />
        </div>
      </section>

      <section>
        <h2 className="text-[10px] font-medium tracking-[0.18em] text-zinc-500 mb-2">
          关系
        </h2>
        <div className="flex flex-col gap-1.5">
          {topRelations.length === 0 && (
            <p className="px-1 text-xs text-zinc-600">尚无羁绊</p>
          )}
          {topRelations.map((r) => (
            <div
              key={r.characterId}
              className="flex items-center justify-between gap-2 rounded-md px-1.5 py-1 text-xs">
              <span className="truncate text-zinc-300">{r.characterName}</span>
              <span className="shrink-0 font-mono text-[10px] text-amber-400/90 tabular-nums">
                {getAffectionStageLabel(r.affection, affectionStages)}{' '}
                {r.affection}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2 className="text-[10px] font-medium tracking-[0.18em] text-zinc-500 mb-2">
          记忆
        </h2>
        <div className="flex flex-col gap-2">
          {latestMemories.length === 0 && (
            <p className="px-1 text-xs text-zinc-600">还没有值得记住的事</p>
          )}
          {latestMemories.map((m) => (
            <p
              key={m.id}
              className="rounded-md border-l border-zinc-700/70 pl-2 text-[11px] leading-relaxed text-zinc-400 line-clamp-2">
              {m.content}
            </p>
          ))}
        </div>
      </section>

      <button
        type="button"
        onClick={onOpenArchive}
        className="mt-auto flex items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/50 px-3 py-2 text-xs text-zinc-400 transition-colors hover:border-amber-500/40 hover:text-zinc-200">
        <Archive className="size-3.5" />
        全部档案
      </button>
    </aside>
  )
}
