import { describe, test, expect } from 'bun:test'
import { GET } from './route'
import type { NextRequest } from 'next/server'

// 直接调用 route handler（绕过 Next 路由层），params 走 Next 16 的 Promise 约定
function callGet(id: string) {
  return GET(new Request(`http://localhost/api/avatars/${id}`) as NextRequest, {
    params: Promise.resolve({ id })
  })
}

describe('GET /api/avatars/[id]', () => {
  test('已配置头像的角色返回 200 + image/png', async () => {
    const res = await callGet('lia')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    const buf = await res.arrayBuffer()
    expect(buf.byteLength).toBeGreaterThan(0)
  })

  test('白名单外的 id（已删除角色）返回 404', async () => {
    const res = await callGet('alia')
    expect(res.status).toBe(404)
  })

  test('路径穿越 id 返回 404（不触碰文件系统）', async () => {
    const res = await callGet('../saves')
    expect(res.status).toBe(404)
  })
})
