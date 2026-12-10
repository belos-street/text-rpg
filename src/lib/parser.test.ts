import { describe, test, expect } from 'bun:test'
import {
  parseGameUpdate,
  extractNarration,
  extractChoices,
  narrationPreview,
  inspectNarration,
  normalizeNarration,
  inspectTurnOutput
} from './parser'

const validUpdate = {
  type: 'game_update',
  narration: '我睁开眼睛，夕阳的余晖洒在旧城区的石板路上。',
  choices: [
    { id: 'A', text: '起身环顾四周' },
    { id: 'B', text: '检查口袋里的东西' }
  ],
  stateChanges: { hp: '85', gold: 20, location: '王都·旧城区' },
  affectionChanges: { lia: 2, 不是ID的名字: -1 },
  harmonyChange: 1,
  newMemory: { type: 'event', content: '在旧城区醒来', importance: 8 },
  newItems: [{ id: 'I003', name: '无名吊坠' }],
  scene: { mood: '平静微澜', weather: '晴', time: '黄昏' }
}

describe('parseGameUpdate', () => {
  test('解析纯 JSON', () => {
    const parsed = parseGameUpdate(JSON.stringify(validUpdate))
    expect(parsed).not.toBeNull()
    expect(parsed?.narration).toContain('我睁开眼睛')
    expect(parsed?.choices).toHaveLength(2)
    expect(parsed?.stateChanges?.hp).toBe(85)
    expect(parsed?.stateChanges?.hp).toBeTypeOf('number')
  })

  test('解析 ```json 代码围栏包裹的 JSON', () => {
    const parsed = parseGameUpdate(
      '```json\n' + JSON.stringify(validUpdate) + '\n```'
    )
    expect(parsed?.narration).toContain('我睁开眼睛')
  })

  test('JSON 前后有杂文时仍可解析（取平衡括号对象）', () => {
    const parsed = parseGameUpdate(
      '好的，冒险开始！\n' + JSON.stringify(validUpdate) + '\n祝玩得开心！'
    )
    expect(parsed?.narration).toContain('我睁开眼睛')
  })

  test('叙述文本内含花括号不破坏解析', () => {
    const withBraces = {
      ...validUpdate,
      narration: '墙上刻着 {怪异} 的符号，形状像 }{ 。'
    }
    const parsed = parseGameUpdate(JSON.stringify(withBraces))
    expect(parsed?.narration).toContain('{怪异}')
  })

  test('数值型字符串被强转为 number', () => {
    const parsed = parseGameUpdate(JSON.stringify(validUpdate))
    expect(parsed?.stateChanges?.hp).toBe(85)
    expect(parsed?.harmonyChange).toBe(1)
  })

  test("非法数值字段被剔除而非污染（hp: 'high' → undefined）", () => {
    const bad = { ...validUpdate, stateChanges: { hp: 'high', mp: 30 } }
    const parsed = parseGameUpdate(JSON.stringify(bad))
    expect(parsed?.stateChanges?.hp).toBeUndefined()
    expect(parsed?.stateChanges?.mp).toBe(30)
  })

  test('非法 newMemory.type 降级为 event', () => {
    const bad = {
      ...validUpdate,
      newMemory: { type: 'whatever', content: 'x', importance: 99 }
    }
    const parsed = parseGameUpdate(JSON.stringify(bad))
    expect(parsed?.newMemory?.type).toBe('event')
    expect(parsed?.newMemory?.importance).toBe(5)
  })

  test('不完整 JSON 返回 null（流式中）', () => {
    const partial = '{"type": "game_update", "narration": "写到一半'
    expect(parseGameUpdate(partial)).toBeNull()
  })

  test('presentCharacters 透传（路由层负责白名单过滤）', () => {
    const json = JSON.stringify({
      type: 'game_update',
      narration: '她抬起头。',
      choices: [{ id: 'A', text: '点头' }],
      presentCharacters: ['lia', 'not-a-real-id']
    })
    expect(parseGameUpdate(json)?.presentCharacters).toEqual([
      'lia',
      'not-a-real-id'
    ])
  })

  test('presentCharacters 超过 4 个时整字段剔除（回退子串检测）', () => {
    const json = JSON.stringify({
      type: 'game_update',
      narration: '众人围坐。',
      choices: [{ id: 'A', text: '点头' }],
      presentCharacters: ['a', 'b', 'c', 'd', 'e']
    })
    expect(parseGameUpdate(json)?.presentCharacters).toBeUndefined()
  })

  test('完全无 JSON 返回 null', () => {
    expect(parseGameUpdate('这是一段没有格式化输出的文字。')).toBeNull()
  })

  test('同义改写的选项被合并（只保留一个）', () => {
    const json = JSON.stringify({
      type: 'game_update',
      narration: '她看着我。',
      choices: [
        { id: 'A', text: '轻声说：「你的名字真好听。」' },
        { id: 'B', text: '轻声说：你的名字真好听' },
        { id: 'C', text: '转身离开' }
      ]
    })
    const choices = parseGameUpdate(json)?.choices ?? []
    expect(choices).toHaveLength(2)
    expect(choices[0].text).toContain('你的名字真好听')
    expect(choices[1].text).toBe('转身离开')
  })

  test('占位选项被剔除，ID 重排为 A/B', () => {
    const json = JSON.stringify({
      type: 'game_update',
      narration: '她看着我。',
      choices: [
        { id: 'A', text: '自由输入' },
        { id: 'B', text: '点头示意' },
        { id: 'C', text: '开口询问' }
      ]
    })
    const choices = parseGameUpdate(json)?.choices ?? []
    expect(choices.map((c) => c.text)).toEqual(['点头示意', '开口询问'])
    expect(choices.map((c) => c.id)).toEqual(['A', 'B'])
  })

  test('超过 4 个选项时截断并重排 ID', () => {
    const json = JSON.stringify({
      type: 'game_update',
      narration: '她看着我。',
      choices: ['走', '留', '问', '笑', '哭'].map((t, i) => ({
        id: String.fromCharCode(69 + i),
        text: `选择${t}`
      }))
    })
    const choices = parseGameUpdate(json)?.choices ?? []
    expect(choices).toHaveLength(4)
    expect(choices.map((c) => c.id)).toEqual(['A', 'B', 'C', 'D'])
  })

  test('tone 保留合法值，非法值回退为 act', () => {
    const json = JSON.stringify({
      type: 'game_update',
      narration: '她看了你一眼。',
      choices: [
        { id: 'A', text: '上前一步', tone: 'heart' },
        { id: 'B', text: '退后观察', tone: 'bogus' }
      ]
    })
    const choices = parseGameUpdate(json)?.choices ?? []
    expect(choices[0].tone).toBe('heart')
    expect(choices[1].tone).toBe('act')
  })

  test('与 game_update 无关的 JSON 返回 null', () => {
    expect(parseGameUpdate('{"foo": "bar"}')).toBeNull()
  })

  test('JSON 后跟第二个对象时取第一个合法对象', () => {
    const parsed = parseGameUpdate(
      JSON.stringify(validUpdate) + '\n{"other": 1}'
    )
    expect(parsed?.narration).toContain('我睁开眼睛')
  })
})

describe('inspectNarration', () => {
  test('完整句子返回 null', () => {
    expect(inspectNarration('她抬起头，看了我一眼。')).toBeNull()
    expect(inspectNarration('「你来了。」')).toBeNull()
  })

  test('半句结尾被识别（模型提前闭合 JSON）', () => {
    expect(inspectNarration('她摸出那张布签，在')).toBe('叙述未以完整句子结尾')
  })

  test('空叙述被识别', () => {
    expect(inspectNarration('   ')).toBe('叙述为空')
  })

  test('混入英文被识别', () => {
    const text = '灯笼晃了晃。' + 'lantern light catches the silver thread. '
    expect(inspectNarration(text)).toContain('混入英文')
  })

  test('单个英文单词回流也被识别（MoE 的典型形态）', () => {
    expect(
      inspectNarration('那是她在医案上读到 unfamiliar 的症状时才有的神情。')
    ).toContain('混入英文')
  })

  test('元评论/拒答被识别', () => {
    expect(inspectNarration('关于这个问题，我无法提供具体的运行方案。')).toBe(
      '出现元评论/拒答'
    )
    expect(inspectNarration('关于关于关于，这是一段场景描写。')).toBe(
      '出现元评论/拒答'
    )
  })

  test('「不是」句式密度过高被识别', () => {
    const text =
      '他不是在笑，她也不是。这不是玩笑，更不是安慰。' +
      '那不是她的错，也不是他的错。不是害怕，只是担心。'.repeat(12) +
      '她把药箱扣好，转身走向门口。'
    expect(inspectNarration(text)).toContain('「不是」句式重复')
  })

  test('偶尔使用「不是」不告警', () => {
    expect(
      inspectNarration('「我不是在笑。」她低下头，把药箱扣好。')
    ).toBeNull()
  })
})

describe('inspectTurnOutput', () => {
  const ok = parseGameUpdate(JSON.stringify(validUpdate))

  test('合格回合返回 null', () => {
    expect(inspectTurnOutput(ok, JSON.stringify(validUpdate))).toBeNull()
  })

  test('解析失败与空输出都要重掷', () => {
    expect(inspectTurnOutput(null, '{"narration":')).toBe('结构化解析失败')
    expect(inspectTurnOutput(null, '   ')).toBe('输出为空')
  })

  test('选项不足要重掷', () => {
    const single = parseGameUpdate(
      JSON.stringify({
        type: 'game_update',
        narration: '她看了我一眼。',
        choices: [{ id: 'A', text: '点头' }]
      })
    )
    expect(inspectTurnOutput(single, '{}')).toBe('选项不足（1 个）')
  })

  test('「不是」密度只记日志不触发重掷（避免无限重试）', () => {
    const heavy = parseGameUpdate(
      JSON.stringify({
        ...validUpdate,
        narration:
          '他不是在笑，她也不是。这不是玩笑，更不是安慰。那不是她的错。'.repeat(12)
      })
    )
    expect(inspectNarration(heavy!.narration)).toContain('「不是」')
    expect(inspectTurnOutput(heavy, '{}')).toBeNull()
  })
})

describe('normalizeNarration', () => {
  test('ASCII 双引号对白转为「」', () => {
    expect(normalizeNarration('"老板，这本收不收？"他问。')).toBe(
      '「老板，这本收不收？」他问。'
    )
  })

  test('中文引号对白转为「」', () => {
    expect(normalizeNarration('她说：“我不卖。”')).toBe('她说：「我不卖。」')
  })

  test('已经是「」的内容原样保留', () => {
    const text = '【莉娅】「你终于醒了。」'
    expect(normalizeNarration(text)).toBe(text)
  })
})

describe('extractNarration', () => {
  test('完整 JSON 返回 narration', () => {
    expect(extractNarration(JSON.stringify(validUpdate))).toContain(
      '我睁开眼睛'
    )
  })

  test('流式半截 JSON 提取已生成的部分叙述', () => {
    const partial =
      '{"type": "game_update", "narration": "我睁开眼睛，看到一位银发的少女'
    expect(extractNarration(partial)).toBe('我睁开眼睛，看到一位银发的少女')
  })

  test('流式半截 JSON 处理转义换行', () => {
    const partial =
      '{"type": "game_update", "narration": "第一行。\\n第二行还在写'
    expect(extractNarration(partial)).toBe('第一行。\n第二行还在写')
  })

  test('转义符落在 chunk 边界时不输出孤立的反斜杠（避免预览整段重绘）', () => {
    const partial = '{"type": "game_update", "narration": "第一行。\\'
    expect(extractNarration(partial)).toBe('第一行。')
  })

  test('纯文本直接返回原文', () => {
    const text = '这是一段纯文本叙述。'
    expect(extractNarration(text)).toBe(text)
  })

  test('围栏 JSON 解析成功时取 narration 而非删除围栏', () => {
    const fenced = '```json\n' + JSON.stringify(validUpdate) + '\n```'
    expect(extractNarration(fenced)).toContain('我睁开眼睛')
  })
})

describe('extractChoices', () => {
  test('返回 choices 数组', () => {
    const choices = extractChoices(JSON.stringify(validUpdate))
    expect(choices).toHaveLength(2)
    expect(choices[0].id).toBe('A')
  })

  test('无 choices 时返回空数组', () => {
    expect(extractChoices('没有格式化输出')).toEqual([])
  })
})

describe('narrationPreview', () => {
  test('无 narration 键时回退为清洗文本', () => {
    expect(narrationPreview('普通文本输出')).toBe('普通文本输出')
  })

  test('未完成的 JSON 且 narration 键未出现时返回空串（不泄漏原始 JSON）', () => {
    expect(narrationPreview('{\n  "type": "game_u')).toBe('')
  })
})
