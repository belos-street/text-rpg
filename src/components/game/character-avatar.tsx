'use client'

import { useState } from 'react'
import { cn } from '@/lib/utils'

interface CharacterAvatarProps {
  characterId: string
  characterName: string
  /** 头像加载失败时的回退图标（config.characterEmoji）；为空则回退叙事者 🌙 */
  fallbackEmoji?: string
  /** 尺寸与字号一起传，如 'size-7 text-xs'（回退 emoji 继承字号） */
  className?: string
}

/**
 * 角色头像：优先加载 /api/avatars/[id]，onError 逐级回退 emoji → 🌙。
 * 不需要预先知道哪些角色配置了头像。
 */
export function CharacterAvatar({
  characterId,
  characterName,
  fallbackEmoji,
  className
}: CharacterAvatarProps) {
  const [failed, setFailed] = useState(false)

  if (failed) {
    return (
      <div
        aria-label={characterName}
        className={cn(
          'shrink-0 rounded-full bg-zinc-800 border border-zinc-700/60 flex items-center justify-center leading-none',
          className
        )}>
        <span>{fallbackEmoji || '🌙'}</span>
      </div>
    )
  }

  return (
    // 头像为 28-64px 小图且走动态路由，next/image 优化收益为负，豁免 no-img-element
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/api/avatars/${characterId}`}
      alt={characterName}
      onError={() => setFailed(true)}
      className={cn(
        'shrink-0 rounded-full object-cover border border-zinc-700/60 bg-zinc-900',
        className
      )}
    />
  )
}
