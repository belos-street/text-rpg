import { describe, test, expect } from 'bun:test'
import { loadHeroineProfile } from './game-data'

describe('loadHeroineProfile（女主档案解析）', () => {
  test('白名单角色返回三节资料', () => {
    const profile = loadHeroineProfile('lia')
    expect(profile).not.toBeNull()
    expect(profile!.characterName).toBe('莉娅')
    expect(profile!.title).toContain('No.01')
    // 基础信息行解析为 - **label**：value 格式
    expect(profile!.basics.some((l) => l.includes('年龄'))).toBe(true)
    expect(profile!.personality.length).toBeGreaterThan(0)
    expect(profile!.background.length).toBeGreaterThan(0)
  })

  test('角色 ID 与档案文件按排序序号一一对应', () => {
    // 第 18 个角色是椿（18_和服商人椿.md）
    const profile = loadHeroineProfile('tsubaki')
    expect(profile!.characterName).toBe('椿')
    expect(profile!.title).toContain('椿')
  })

  test('白名单外（已删除）角色返回 null', () => {
    expect(loadHeroineProfile('alia')).toBeNull()
  })

  test('路径穿越 id 返回 null（不触碰文件系统）', () => {
    expect(loadHeroineProfile('../00_故事配置/config')).toBeNull()
  })
})
