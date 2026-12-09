import OpenAI from 'openai'
import { loadStoryConfig, storyConfigMtime } from './game-data'
import { checkAiEnv } from './env'

function getApiKey(): string {
  return process.env.AI_API_KEY || ''
}

function getModel(): string {
  return process.env.AI_MODEL || 'deepseek-chat'
}

function getTemperature(): number {
  const value = Number(process.env.AI_TEMPERATURE)
  return process.env.AI_TEMPERATURE && Number.isFinite(value) ? value : 0.9
}

function getMaxTokens(): number {
  const value = Number(process.env.AI_MAX_TOKENS)
  return process.env.AI_MAX_TOKENS && Number.isFinite(value) ? value : 4096
}

/** 本地端点扩展字段：按请求指定上下文窗口（游戏提示词约 1 万 token，默认窗口不够） */
function getContextLength(): number | undefined {
  const raw = process.env.AI_CONTEXT_LENGTH
  if (!raw) return undefined
  const value = Number(raw)
  return Number.isFinite(value) && value > 0 ? value : undefined
}

/** 频次惩罚：抑制同句式与词汇在单回合内反复出现（"不是……而是" 是最明显的一类） */
function getFrequencyPenalty(): number {
  const value = Number(process.env.AI_FREQUENCY_PENALTY)
  return process.env.AI_FREQUENCY_PENALTY && Number.isFinite(value)
    ? value
    : 0.4
}

/** 存在惩罚：鼓励引入新信息，降低整段复述上一回合的概率 */
function getPresencePenalty(): number {
  const value = Number(process.env.AI_PRESENCE_PENALTY)
  return process.env.AI_PRESENCE_PENALTY && Number.isFinite(value) ? value : 0.2
}

function getReasoningEffort():
  | 'none'
  | 'minimal'
  | 'low'
  | 'medium'
  | 'high'
  | 'xhigh'
  | undefined {
  const value = process.env.AI_REASONING
  if (!value) return undefined
  return value as 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh'
}

function isLocalBaseUrl(): boolean {
  try {
    const url = new URL(
      process.env.AI_BASE_URL || 'https://api.deepseek.com/v1'
    )
    return ['127.0.0.1', 'localhost', '::1', '0.0.0.0'].includes(url.hostname)
  } catch {
    return false
  }
}

// AI_STRUCTURED: "auto"（默认，仅本地端点启用）| "on" | "off"
function structuredOutputEnabled(): boolean {
  const mode = (process.env.AI_STRUCTURED || 'auto').toLowerCase()
  if (mode === 'off') return false
  if (mode === 'on') return true
  return isLocalBaseUrl()
}

function getClient(): OpenAI {
  const apiKey = getApiKey()
  const baseURL = process.env.AI_BASE_URL || 'https://api.deepseek.com/v1'
  const isMimo = apiKey.startsWith('tp-')

  const opts: ConstructorParameters<typeof OpenAI>[0] = {
    baseURL,
    // 本地模型服务（Ollama/LM Studio）不校验 key；占位值兜底避免 SDK 因缺失 key 直接抛错
    apiKey: apiKey || 'local-model',
    // 本地模型 JIT 冷启动可能较慢；超时 + 有限重试，避免玩家端无限"思考中"
    timeout: 120_000,
    maxRetries: 1
  }

  if (isMimo) {
    opts.defaultHeaders = { 'api-key': apiKey }
    opts.fetch = (url: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers)
      headers.delete('authorization')
      return fetch(url, { ...init, headers })
    }
  }

  return new OpenAI(opts)
}

// ---------- 结构化输出（D1） ----------

let cachedJsonSchema: Record<string, unknown> | null = null
let cachedSchemaFingerprint = -1

// config.json 变更时自动重建 schema（无需重启开发服务器）
function configSchemaFingerprint(): number {
  return storyConfigMtime()
}

/**
 * 从故事配置构建 game_update 的 JSON Schema。
 * affectionChanges 的 key 枚举全部合法角色 ID（可选输出）——从语法层面杜绝
 * "用角色名当 key"（原 No.3）和编造 ID 的问题；只要求输出确实变化的角色，
 * 避免每回合回显 19 个全 0 键值对的 token 浪费。
 */
export function getGameUpdateJsonSchema(): Record<string, unknown> {
  const fingerprint = configSchemaFingerprint()
  if (cachedJsonSchema && cachedSchemaFingerprint === fingerprint) {
    return cachedJsonSchema
  }
  cachedSchemaFingerprint = fingerprint
  const config = loadStoryConfig()

  const affectionProperties: Record<string, unknown> = {}
  for (const relation of config.initialRelations) {
    affectionProperties[relation.characterId] = { type: 'integer' }
  }

  const stringObject = (keys: string[]) => ({
    type: 'object',
    properties: Object.fromEntries(
      keys.map((key) => [key, { type: 'string' }])
    ),
    required: keys,
    additionalProperties: false
  })

  // B8：章节枚举——LLM 只能输出配置中的章节
  const chapterEnum = config.chapters?.length
    ? { enum: config.chapters }
    : { type: 'string' }
  // B5：flags 白名单——只允许输出配置中声明的标记（可选字段，未声明则不可输出）
  const flagsProperties: Record<string, unknown> = {}
  for (const flagId of Object.keys(config.flags ?? {})) {
    flagsProperties[flagId] = { type: 'boolean' }
  }

  cachedJsonSchema = {
    type: 'object',
    properties: {
      type: { enum: ['game_update'] },
      narration: { type: 'string' },
      choices: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            text: { type: 'string' },
            tone: {
              type: 'string',
              enum: ['act', 'care', 'heart', 'probe']
            }
          },
          required: ['id', 'text', 'tone'],
          additionalProperties: false
        },
        minItems: 2,
        maxItems: 4
      },
      stateChanges: {
        type: 'object',
        properties: {
          hp: { type: 'integer', minimum: 0 },
          mp: { type: 'integer', minimum: 0 },
          gold: { type: 'integer', minimum: 0 },
          location: { type: 'string' },
          chapter: chapterEnum,
          day: { type: 'integer', minimum: 1 },
          time: { type: 'string' }
        },
        required: ['hp', 'mp', 'gold', 'location', 'chapter', 'day', 'time'],
        additionalProperties: false
      },
      affectionChanges: {
        type: 'object',
        properties: affectionProperties,
        // key 白名单限制但全部可选：模型只输出确实变化的角色（实测省 ~100 tokens/回合）
        additionalProperties: false
      },
      affectionReason: { type: 'string' },
      flagsChanges: {
        type: 'object',
        properties: flagsProperties,
        additionalProperties: false
      },
      harmonyChange: { type: 'integer' },
      // 头像精确匹配：叙述中出场/被提及的角色，只能输出配置中的角色 ID
      presentCharacters: {
        type: 'array',
        items: { type: 'string', enum: Object.keys(affectionProperties) },
        maxItems: 4
      },
      newMemory: {
        type: 'object',
        properties: {
          type: { enum: ['event', 'decision', 'item', 'relationship'] },
          content: { type: 'string' },
          importance: { type: 'integer', minimum: 1, maximum: 10 }
        },
        required: ['type', 'content', 'importance'],
        additionalProperties: false
      },
      newItems: { type: 'array', items: stringObject(['id', 'name']) },
      scene: stringObject(['mood', 'weather', 'time']),
      ending: { type: 'string' }
    },
    required: [
      'type',
      'narration',
      'choices',
      'stateChanges',
      'affectionChanges',
      'harmonyChange',
      'newMemory',
      'newItems',
      'scene'
    ],
    additionalProperties: false
  }
  return cachedJsonSchema
}

async function openStream(
  client: OpenAI,
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[],
  options: { structured: boolean; signal?: AbortSignal }
) {
  const model = getModel()
  const reasoningEffort = isLocalBaseUrl() ? getReasoningEffort() : undefined
  const contextLength = getContextLength()

  const params = {
    model,
    messages,
    stream: true as const,
    temperature: getTemperature(),
    max_tokens: getMaxTokens(),
    frequency_penalty: getFrequencyPenalty(),
    presence_penalty: getPresencePenalty(),
    ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
    ...(contextLength ? { context_length: contextLength } : {}),
    ...(options.structured
      ? {
          response_format: {
            type: 'json_schema' as const,
            json_schema: {
              name: 'game_update',
              strict: true,
              schema: getGameUpdateJsonSchema()
            }
          }
        }
      : {})
  } as unknown as Parameters<typeof client.chat.completions.create>[0]

  // 传入第二参数后重载无法收窄到流式类型，这里显式声明为 chunk 异步迭代器
  return (await client.chat.completions.create(params, {
    signal: options.signal
  })) as AsyncIterable<OpenAI.Chat.Completions.ChatCompletionChunk>
}

export async function* streamChat(
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[],
  signal?: AbortSignal
): AsyncGenerator<string> {
  const client = getClient()
  let structured = structuredOutputEnabled()

  let stream
  try {
    stream = await openStream(client, messages, { structured, signal })
  } catch (error) {
    if (!structured || signal?.aborted) throw error
    // 端点不支持 json_schema 时降级重试一次（zod 校验层仍在兜底）
    console.warn(
      '[ai] 结构化输出请求失败，降级为普通模式:',
      error instanceof Error ? error.message : error
    )
    structured = false
    stream = await openStream(client, messages, { structured: false, signal })
  }

  // 可观测性：首 token 延迟/总耗时/结束原因（本地模型调参时最需要的三项）
  const startedAt = Date.now()
  let ttftMs: number | null = null
  let outputChars = 0
  let finishReason: string | null = null

  for await (const chunk of stream) {
    if (signal?.aborted) break
    const choice = chunk.choices[0]
    if (choice?.finish_reason) finishReason = choice.finish_reason
    const content = choice?.delta?.content || ''
    if (content) {
      if (ttftMs === null) ttftMs = Date.now() - startedAt
      outputChars += content.length
      yield content
    }
  }

  console.log(
    '[ai] stream',
    JSON.stringify({
      model: getModel(),
      structured,
      ttftMs,
      totalMs: Date.now() - startedAt,
      outputChars,
      finishReason
    })
  )
}

/**
 * M3 真 LLM 摘要用的一次性补全（非流式）。
 * 与 streamChat 共用客户端配置（超时/重试/reasoning 白名单）。
 */
export async function getChatCompletion(
  messages: { role: string; content: string }[],
  maxTokens: number
): Promise<string> {
  const client = getClient()
  const params: Record<string, unknown> = {
    model: getModel(),
    messages,
    max_tokens: maxTokens,
    stream: false
  }
  const reasoning = getReasoningEffort()
  if (reasoning && isLocalBaseUrl()) {
    params.reasoning_effort = reasoning
  }
  const contextLength = getContextLength()
  if (contextLength) {
    params.context_length = contextLength
  }
  const res = (await client.chat.completions.create(
    params as unknown as Parameters<typeof client.chat.completions.create>[0]
  )) as { choices?: { message?: { content?: string } }[] }
  const raw = res.choices?.[0]?.message?.content ?? ''
  // 推理模型的思考过程可能混入正文，剥掉 <think> 块与代码围栏
  return raw
    .replace(/<think>[\s\S]*?<\/think>/g, '')
    .replace(/```[\s\S]*?```/g, '')
    .trim()
}

/** @returns 配置错误文案；合法时返回 null */
export function checkConfig(): string | null {
  return checkAiEnv()
}
