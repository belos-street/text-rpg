import { describe, test, expect } from 'bun:test'
import { GET } from './route'
import type { NextRequest } from 'next/server'

function callGet(id: string) {
  return GET(
    new Request(`http://localhost/api/characters/${id}`) as NextRequest,
    { params: Promise.resolve({ id }) }
  )
}

describe('GET /api/characters/[id]', () => {
  test('白名单角色返回档案 JSON', async () => {
    const res = await callGet('lia')
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data.characterId).toBe('lia')
    expect(data.characterName).toBe('莉娅')
    expect(Array.isArray(data.basics)).toBe(true)
    expect(data.background.length).toBeGreaterThan(0)
  })

  test('白名单外 id 返回 404', async () => {
    const res = await callGet('alia')
    expect(res.status).toBe(404)
  })
})
