import fs from 'fs'
import path from 'path'
import { NextRequest } from 'next/server'
import { loadStoryConfig } from '@/lib/game-data'

export const runtime = 'nodejs'

// 支持的图片扩展名 → Content-Type（按优先级匹配）
const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif'
}

/**
 * GET /api/avatars/[id] — 返回角色头像（game-data/00_故事配置/avatars/<id>.<ext>）。
 * id 必须在 config.initialRelations 白名单内（防路径穿越，与存档接口同策略）；
 * 未配置头像文件时 404，前端 onError 回退到 characterEmoji。
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const known = loadStoryConfig().initialRelations.some(
    (r) => r.characterId === id
  )
  if (!known) {
    return new Response('Not Found', { status: 404 })
  }

  const dir = path.join(process.cwd(), 'game-data', '00_故事配置', 'avatars')
  try {
    for (const [ext, mime] of Object.entries(MIME_BY_EXT)) {
      const file = path.join(dir, `${id}${ext}`)
      if (fs.existsSync(file)) {
        const data = fs.readFileSync(file)
        return new Response(Uint8Array.from(data), {
          headers: {
            'Content-Type': mime,
            'Cache-Control': 'public, max-age=300'
          }
        })
      }
    }
  } catch (error) {
    console.error('[avatars] 头像读取失败:', id, error)
  }
  return new Response('Not Found', { status: 404 })
}
