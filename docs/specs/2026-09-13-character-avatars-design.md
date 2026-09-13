# 角色头像 + 角色简介 设计

> 日期：2026-09-13 ｜ 状态：已确认（用户选定方案后随做随记）

## 需求

1. 聊天消息按提及角色显示头像（用户已备好 18 张头像图）
2. 关系页签角色卡显示头像，点击弹出角色简介
3. 修复 sidebar items/chapters 页签内容溢出无滚动条 bug

## 决策记录

| 问题 | 决策 |
|------|------|
| 头像存放 | `game-data/00_故事配置/avatars/<characterId>.png`（jpg/jpeg/webp/gif 亦可），API 动态读取——遵守故事数据解耦，不进 git |
| 聊天头像策略 | 按提及角色展示：消息内容含角色名即显示其头像，最多 3 个并排；无角色名回退 🌙 叙事者图标 |
| 简介数据源 | `config.json` 新增可选 `characters` 字段（characterId → `{ intro }` 短简介）；女主 md 继续专供 LLM |
| 头像缺失回退 | `<img onError>` 逐级回退：头像 → characterEmoji → 🌙（聊天）/ emoji（关系卡） |
| 聊天头像匹配（增补 2026-09-14） | 优先 LLM 结构化输出声明 `presentCharacters`（角色 ID 枚举白名单，路由层二次过滤，≤4 个）；旧消息无声明时回退子串检测。起因：子串匹配把"身影"误命中"影" |
| 聊天头像布局（增补 2026-09-14） | 头像组移到气泡上方（`flex-col items-start`），不再占横向空间挤压文本 |
| 角色资料详情（增补 2026-09-14） | `GET /api/characters/[id]` 解析女主 md 三节（基础信息/性格关键词/背景故事）供弹窗展示；文件映射沿用排序序号契约。config `intro` 仍作弹窗顶部短简介（用户后续改为：md 详情为主，intro 可选叠加） |

## 实现

- **类型**：`StoryConfig.characters?: Record<string, { intro?: string }>`（[game-data.ts](../../src/lib/game-data.ts)）
- **API**：`GET /api/avatars/[id]`——id 先过 `initialRelations` characterId 白名单（防穿越），扫描 avatars 目录按扩展名返回图片 + Content-Type；未知 id / 无文件 404；`Cache-Control: public, max-age=300`
- **config 透传**：`/api/config` 增加 `characters` 字段
- **chat-panel**：assistant 消息行左侧头像列（`size-7` 圆角，多头像 `-space-x-1`），流式消息同样检测；名字→ID 映射由 `relations` 在 ChatPanel 层 useMemo 一次
- **sidebar 关系卡**：左侧 40px 头像 + 点击卡片开 Dialog（大头像 / 名字 / 好感阶段 / intro）；未配置 intro 不显示简介段
- **滚动 bug 根因（2026-09-14 修正）**：Radix `Tabs.Root` **渲染真实 DOM**；滚动被架空的真正原因是 `<Tabs>` 根 div 自身作为 flex 子项缺省 `min-height:auto`，被长列表撑到内容高（1372px > 容器 803px），panel 与 viewport 跟随全高展开 → `scrollHeight === clientHeight` 无滚动量。修复：`<Tabs>` 加 `min-h-0`（panel 层的 `overflow-hidden` 有必要但不充分）

## 角色 18 人名单（alia 已删）

lia, lulu, ailin, kage, catherine, selena, elisa, rika, sayo, yuna, vera, fio, maeve, lilith, nightingale, iris, ophelia, tsubaki

> 注意：故事 md 正文（世界观/主线/结局等 11 个文件）仍有「艾莉娅」引用，属内容层决策，由用户后续处理。

## 验证

- 单测：avatars 路由（已知 id 200+Content-Type / 未知 id 404 / 穿越 id 404）
- `bun run verify` 全绿
- 浏览器实测：聊天头像、关系卡弹窗、三页签滚动
