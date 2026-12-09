'use client'

import { Play, Trash2, ChevronLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { timeEmoji } from '@/lib/utils'
import type { SaveMeta } from '@/types'

interface StoryConfig {
  title: string
  subtitle: string
}

interface TitleScreenProps {
  storyConfig: StoryConfig
  saves: SaveMeta[]
  savesLoading: boolean
  endingCount?: number | null
  showNewGame: boolean
  nameInput: string
  onNameInputChange: (v: string) => void
  onShowNewGame: (v: boolean) => void
  onStartNewGame: () => void
  onLoadSave: (id: string) => void
  onDeleteSave: (id: string) => void
}

/** 首页：与游戏内一致的石板灰 + 琥珀色体系，把存档列表当成"行动面板"来读 */
export function TitleScreen({
  storyConfig,
  saves,
  savesLoading,
  endingCount,
  showNewGame,
  nameInput,
  onNameInputChange,
  onShowNewGame,
  onStartNewGame,
  onLoadSave,
  onDeleteSave
}: TitleScreenProps) {
  const panelClass =
    'rounded-xl border border-zinc-800 bg-[#0c1117]/80 backdrop-blur'

  const newGameForm = (
    <div className={`${panelClass} space-y-3 p-5`}>
      <p className="font-mono text-[10px] tracking-[0.18em] text-zinc-500">
        新的冒险
      </p>
      <Input
        id="player-name"
        name="playerName"
        placeholder="输入你的名字……"
        value={nameInput}
        onChange={(e) => onNameInputChange(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && onStartNewGame()}
        className="h-11 border-zinc-700 bg-zinc-900/60 text-center text-base text-zinc-100 placeholder:text-zinc-600 focus-visible:border-amber-500/50 focus-visible:ring-amber-500/20"
      />
      <Button
        onClick={onStartNewGame}
        disabled={!nameInput.trim()}
        className="h-11 w-full bg-amber-500 text-[13px] font-medium text-zinc-950 hover:bg-amber-400">
        <Play className="mr-2 size-4 fill-current" />
        开始新的冒险
      </Button>
      {saves.length > 0 && (
        <button
          type="button"
          onClick={() => onShowNewGame(false)}
          className="flex w-full items-center justify-center gap-1 text-xs text-zinc-500 transition-colors hover:text-zinc-300">
          <ChevronLeft className="size-3.5" />
          返回存档列表
        </button>
      )}
    </div>
  )

  return (
    <div className="relative min-h-[100dvh] overflow-y-auto bg-[#080a0d]">
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 opacity-40"
        style={{
          backgroundImage:
            'linear-gradient(rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.03) 1px, transparent 1px)',
          backgroundSize: '32px 32px'
        }}
      />
      <div
        aria-hidden
        className="pointer-events-none fixed -top-40 left-1/2 h-[560px] w-[560px] -translate-x-1/2 rounded-full bg-amber-500/10 blur-[140px]"
      />

      <div className="relative mx-auto flex min-h-[100dvh] w-full max-w-2xl flex-col justify-center px-6 py-14">
        <p className="font-mono text-[10px] tracking-[0.24em] text-amber-400/70">
          TEXT RPG · SAVE SELECT
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-zinc-100 md:text-4xl">
          {storyConfig.title}
        </h1>
        <p className="mt-2 text-sm text-zinc-500">{storyConfig.subtitle}</p>
        {endingCount != null && endingCount > 0 && (
          <div className="mt-4 inline-flex w-fit items-center gap-1.5 rounded-full border border-amber-500/25 bg-amber-500/10 px-3 py-1 font-mono text-[10px] text-amber-300/90">
            🏆 结局图鉴 · 已解锁 {endingCount}
          </div>
        )}

        <div className="mt-10 space-y-6">
          {showNewGame ? (
            newGameForm
          ) : saves.length > 0 ? (
            <>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => onShowNewGame(true)}
                  className="flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200 transition-colors hover:border-amber-400/60 hover:bg-amber-500/15">
                  <Play className="size-3.5 fill-current" />
                  新的冒险
                </button>
                <span className="font-mono text-[10px] tracking-[0.18em] text-zinc-600">
                  继续游戏 · {saves.length}
                </span>
              </div>

              <ScrollArea className="max-h-[52vh] md:max-h-[380px]">
                <div className="space-y-2 pr-1">
                  {saves.map((save) => (
                    <div
                      key={save.id}
                      className="group relative flex items-stretch overflow-hidden rounded-xl border border-zinc-800 bg-[#0c1117]/80 transition-all duration-200 hover:-translate-y-0.5 hover:border-amber-500/40 hover:bg-[#0f1620]">
                      <span className="w-1 shrink-0 bg-zinc-800 transition-colors group-hover:bg-amber-400/70" />
                      <button
                        type="button"
                        onClick={() => onLoadSave(save.id)}
                        className="min-w-0 flex-1 px-4 py-3 text-left">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[10px] text-zinc-500">
                            SAVE {String(save.slot).padStart(2, '0')}
                          </span>
                          <span className="truncate text-sm text-zinc-100">
                            {save.playerName}
                          </span>
                          <span className="ml-auto shrink-0 font-mono text-[10px] text-zinc-500">
                            {save.chapter}
                          </span>
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-500">
                          <span className="flex items-center gap-1">
                            <span aria-hidden>📍</span>
                            <span className="truncate">{save.location}</span>
                          </span>
                          <span className="flex items-center gap-1">
                            <span aria-hidden>{timeEmoji(save.time)}</span>第{' '}
                            {save.day} 天 · {save.time}
                          </span>
                          <span className="flex items-center gap-1">
                            <span aria-hidden>❤️</span>
                            {save.hp}/{save.maxHp}
                          </span>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSave(save.id)}
                        aria-label={`删除 ${save.playerName} 的存档`}
                        className="flex w-10 shrink-0 items-center justify-center text-zinc-600 transition-colors hover:bg-red-950/20 hover:text-red-400"
                        title="删除存档">
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </ScrollArea>
            </>
          ) : savesLoading ? (
            <div className={`${panelClass} flex items-center gap-2 p-5`}>
              <span className="size-1.5 animate-pulse rounded-full bg-amber-400" />
              <p className="font-mono text-[11px] text-zinc-500">
                正在检查存档……
              </p>
            </div>
          ) : (
            newGameForm
          )}
        </div>

        <p className="mt-12 font-mono text-[10px] tracking-[0.14em] text-zinc-700">
          本地运行 · 结构化叙事 · 存档自动保存
        </p>
      </div>
    </div>
  )
}
