import { NextRequest } from 'next/server'
import { loadHeroineProfile } from '@/lib/game-data'

export const runtime = 'nodejs'

/**
 * GET /api/characters/[id] — 返回女主档案解析结果（基础信息/性格/背景故事）。
 * id 必须在 config.initialRelations 白名单内（与 /api/avatars 同策略）。
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const profile = loadHeroineProfile(id)
  if (!profile) {
    return Response.json({ error: '角色不存在' }, { status: 404 })
  }
  return Response.json(profile)
}
